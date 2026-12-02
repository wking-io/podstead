import { Effect, Exit, FileSystem, Schema } from "effect";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runNpm } from "./npm";
import { LocalError } from "./errors";

const packageRoot = fileURLToPath(new URL("../", import.meta.url).href);

const Version = Schema.String.check(Schema.isPattern(/^\d+\.\d+\.\d+$/));

const Manifest = Schema.Struct({ name: Schema.Literal("@podstead/cli"), version: Version });

const Workspace = Schema.Struct({
  format: Schema.Literal(1),
  version: Version,
  source: Schema.Literals(["registry", "local"]),
  status: Schema.Literals([
    "preparing",
    "prepared",
    "installing",
    "ready",
    "preparation-failed",
    "install-failed",
  ]),
});

type Workspace = typeof Workspace.Type;

export function transitionWorkspace(state: Workspace, status: Workspace["status"]): Workspace {
  const allowed: Record<Workspace["status"], ReadonlyArray<Workspace["status"]>> = {
    preparing: ["prepared", "preparation-failed"],
    prepared: ["installing"],
    installing: ["ready", "install-failed", "installing"],
    ready: ["installing"],
    "preparation-failed": [],
    "install-failed": ["installing"],
  };

  if (!allowed[state.status].includes(status)) {
    throw new Error(`Cannot move a workspace from ${state.status} to ${status}.`);
  }

  return { ...state, status };
}

const saveWorkspace = Effect.fn(function* (directory: string, state: Workspace) {
  const fs = yield* FileSystem.FileSystem;
  const file = join(directory, "podstead.workspace.json");
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  yield* Effect.acquireUseRelease(
    fs.writeFileString(temporary, JSON.stringify(state, null, 2) + "\n", {
      mode: 0o600,
      flag: "wx",
    }),
    () => fs.rename(temporary, file),
    () => fs.remove(temporary, { force: true }).pipe(Effect.orDie),
  );
});

const TemplatePackage = Schema.Struct({
  name: Schema.String,
  private: Schema.Literal(true),
  type: Schema.Literal("module"),
  scripts: Schema.Record(Schema.String, Schema.String),
  dependencies: Schema.Record(Schema.String, Schema.String),
  devDependencies: Schema.Record(Schema.String, Schema.String),
});

const workspacePackageSpec = (
  name: string,
  version: string,
  source: Workspace["source"],
): string =>
  source === "local" ? `file:.podstead/packages/podstead-${name}-${version}.tgz` : version;

const preparePackages = Effect.fn(function* (
  directory: string,
  version: string,
  source: Workspace["source"],
) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(join(directory, ".podstead"), { recursive: true });

  if (source === "local") {
    const destination = join(directory, ".podstead/packages");
    yield* fs.makeDirectory(destination, { recursive: true });

    for (const name of ["sdk", "ui"]) {
      yield* fs.copy(
        join(packageRoot, `dist/packages/podstead-${name}-${version}.tgz`),
        join(destination, `podstead-${name}-${version}.tgz`),
        { overwrite: false },
      );
    }

    yield* runNpm(packageRoot, ["pack", "--ignore-scripts", "--pack-destination", destination]);
  }

  const packageFile = join(directory, "package.json");

  const template = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(TemplatePackage))(
    yield* fs.readFileString(packageFile),
  );

  const dependencies = { ...template.dependencies };

  for (const name of ["cli", "sdk", "ui"]) {
    dependencies[`@podstead/${name}`] = workspacePackageSpec(name, version, source);
  }

  yield* fs.writeFileString(
    packageFile,
    JSON.stringify({ ...template, dependencies }, null, 2) + "\n",
  );
});

const prepareWorkspace = Effect.fn(function* (directory: string, state: Workspace) {
  const fs = yield* FileSystem.FileSystem;
  const template = join(packageRoot, "dist/workspace");

  for (const entry of yield* fs.readDirectory(template)) {
    yield* fs.copy(join(template, entry), join(directory, entry), { overwrite: false });
  }

  yield* fs.rename(join(directory, "gitignore"), join(directory, ".gitignore"));
  yield* preparePackages(directory, state.version, state.source);
  const prepared = transitionWorkspace(state, "prepared");
  yield* saveWorkspace(directory, prepared);

  return prepared;
});

export type InitializeWorkspaceOptions = {
  readonly skipInstall?: boolean;
  readonly local?: boolean;
};

export const initializeWorkspace = Effect.fn(function* (
  path: string,
  options: InitializeWorkspaceOptions = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const directory = resolve(path);

  const manifest = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Manifest))(
    yield* fs.readFileString(join(packageRoot, "package.json")),
  );

  yield* fs.makeDirectory(directory);

  const state: Workspace = {
    format: 1,
    version: manifest.version,
    source: options.local ? "local" : "registry",
    status: "preparing",
  };

  yield* saveWorkspace(directory, state);

  const prepared = yield* prepareWorkspace(directory, state).pipe(
    Effect.onExit((exit) =>
      Exit.isFailure(exit)
        ? saveWorkspace(directory, transitionWorkspace(state, "preparation-failed")).pipe(
            Effect.orDie,
          )
        : Effect.void,
    ),
    Effect.mapError(
      (cause) =>
        new LocalError({
          operation: "workspace.prepare",
          cause,
          message: `Workspace preparation failed in ${directory}. Existing files were retained; inspect them before retrying in a new directory.`,
        }),
    ),
  );

  return options.skipInstall ? { directory, ...prepared } : yield* installWorkspace(directory);
});

export const installWorkspace = Effect.fn(function* (path: string) {
  const fs = yield* FileSystem.FileSystem;
  const directory = resolve(path);
  const lockPath = join(directory, ".podstead/install.lock");
  yield* fs.makeDirectory(join(directory, ".podstead"), { recursive: true });

  return yield* Effect.acquireUseRelease(
    fs
      .writeFileString(
        lockPath,
        JSON.stringify({ pid: process.pid, started: new Date().toISOString() }) + "\n",
        { mode: 0o600, flag: "wx" },
      )
      .pipe(
        Effect.mapError(
          (cause) =>
            new LocalError({
              operation: "workspace.lock",
              cause,
              message: `Cannot acquire ${lockPath}. If another installation was interrupted, verify its recorded process has stopped before removing the lock.`,
            }),
        ),
      ),
    () => installDependencies(directory),
    () => fs.remove(lockPath).pipe(Effect.orDie),
  );
});

const installDependencies = Effect.fn(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;

  const state = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Workspace))(
    yield* fs.readFileString(join(directory, "podstead.workspace.json")),
  );

  const configured = yield* Schema.decodeUnknownEffect(
    Schema.fromJsonString(
      Schema.Struct({
        dependencies: Schema.Record(Schema.String, Schema.String),
      }),
    ),
  )(yield* fs.readFileString(join(directory, "package.json")));

  for (const name of ["cli", "sdk", "ui"]) {
    if (
      configured.dependencies[`@podstead/${name}`] !==
      workspacePackageSpec(name, state.version, state.source)
    ) {
      return yield* Effect.fail(
        new LocalError({
          operation: "workspace.install",
          message:
            "The workspace package set changed. Review package.json before installing dependencies.",
        }),
      );
    }
  }

  const installing = transitionWorkspace(state, "installing");
  yield* saveWorkspace(directory, installing);

  return yield* Effect.gen(function* () {
    yield* runNpm(directory, ["install"]);
    yield* runNpm(directory, ["run", "check"]);
    const ready = transitionWorkspace(installing, "ready");
    yield* saveWorkspace(directory, ready);

    return {
      directory,
      ...ready,
      preview: "npm run dev",
      connect: "podstead connect URL --token-file FILE",
    };
  }).pipe(
    Effect.onExit((exit) =>
      Exit.isFailure(exit)
        ? saveWorkspace(directory, transitionWorkspace(installing, "install-failed")).pipe(
            Effect.orDie,
          )
        : Effect.void,
    ),
    Effect.mapError(
      (cause) =>
        new LocalError({
          operation: "workspace.install",
          cause,
          message: `Workspace dependency installation or checks failed. Review the files in ${directory}, then retry with podstead workspace install ${JSON.stringify(directory)}.`,
        }),
    ),
  );
});
