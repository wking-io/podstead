import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { Effect, FileSystem, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { runNpm } from "../../packages/cli/src/npm.ts";

export const Version = Schema.String.check(
  Schema.isPattern(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
);

const Commit = Schema.String.check(Schema.isPattern(/^[a-f0-9]{40}$/));

const Digest = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/));

const Integrity = Schema.String.check(Schema.isPattern(/^sha512-[A-Za-z0-9+/]{86}==$/));

const PackageName = Schema.Literals([
  "@podstead/sdk",
  "@podstead/ui",
  "@podstead/cli",
  "@podstead/installer",
]);

const Filename = Schema.String.check(
  Schema.isPattern(/^podstead-(sdk|ui|cli|installer)-\d+\.\d+\.\d+\.tgz$/),
);

export const packageNames = ["sdk", "ui", "cli", "installer"] as const;

const workspacePackageNames = ["sdk", "ui", "cli"] as const;

const Package = Schema.Struct({ name: Schema.String, version: Version });

const Lock = Schema.Struct({
  version: Version,
  packages: Schema.Record(Schema.String, Schema.Unknown),
});

const Template = Schema.Struct({ dependencies: Schema.Record(Schema.String, Schema.String) });

const Packed = Schema.Array(
  Schema.Struct({
    name: PackageName,
    version: Version,
    filename: Filename,
    integrity: Integrity,
    files: Schema.Array(Schema.Struct({ path: Schema.String })),
  }),
);

const Artifact = Schema.Struct({
  name: PackageName,
  filename: Filename,
  integrity: Integrity,
  sha256: Digest,
});

export const Manifest = Schema.Struct({
  format: Schema.Literal(1),
  version: Version,
  commit: Commit,
  notesSha256: Digest,
  packages: Schema.Array(Artifact),
});

export type Manifest = typeof Manifest.Type;

export function digest(bytes: Uint8Array, algorithm = "sha256") {
  return createHash(algorithm)
    .update(bytes)
    .digest(algorithm === "sha512" ? "base64" : "hex");
}

const readPackage = Effect.fn(function* (path: string) {
  const fs = yield* FileSystem.FileSystem;

  return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Package))(
    yield* fs.readFileString(path),
  );
});

export const sourceCommit = Effect.fn(function* () {
  const child = yield* ChildProcess.make("git", ["rev-parse", "HEAD"]);

  const [output, code] = yield* Effect.all(
    [child.stdout.pipe(Stream.decodeText(), Stream.mkString), child.exitCode],
    { concurrency: "unbounded" },
  );

  if (code !== 0) {
    return yield* Effect.fail(new Error("Cannot identify release source."));
  }

  return yield* Schema.decodeUnknownEffect(Commit)(output.trim());
}, Effect.scoped);

export const validateSource = Effect.fn(function* (input: string, root: string = ".") {
  const version = yield* Schema.decodeUnknownEffect(Version)(input);
  const fs = yield* FileSystem.FileSystem;

  const lock = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Lock))(
    yield* fs.readFileString(join(root, "package-lock.json")),
  );

  const template = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Template))(
    yield* fs.readFileString(join(root, "packages/cli/workspace/package.json")),
  );

  if (lock.version !== version) {
    return yield* Effect.fail(new Error("Lockfile version does not match the release."));
  }

  for (const path of [
    "",
    "apps/worker",
    "packages/contracts",
    "packages/core",
    ...packageNames.map((name) => `packages/${name}`),
  ]) {
    const pkg = yield* readPackage(join(root, path, "package.json"));
    const locked = yield* Schema.decodeUnknownEffect(Package)(lock.packages[path]);

    if (pkg.version !== version || locked.version !== version) {
      return yield* Effect.fail(new Error(`Version mismatch in ${path || "root"}.`));
    }
  }

  for (const name of workspacePackageNames) {
    if (template.dependencies[`@podstead/${name}`] !== version) {
      return yield* Effect.fail(
        new Error(`Workspace template does not pin @podstead/${name}@${version}.`),
      );
    }
  }

  const notes = yield* fs.readFileString(join(root, `docs/releases/${version}.md`));

  if (!notes.startsWith(`# Podstead ${version}\n`)) {
    return yield* Effect.fail(new Error("Missing versioned release notes."));
  }

  return version;
});

function validateFiles(files: ReadonlyArray<{ readonly path: string }>) {
  for (const required of ["README.md", "LICENSE", "package.json"]) {
    if (!files.some((file) => file.path === required)) {
      throw new Error(`Package is missing ${required}.`);
    }
  }

  for (const { path } of files) {
    if (!["README.md", "LICENSE", "package.json"].includes(path) && !path.startsWith("dist/")) {
      throw new Error(`Unexpected package file: ${path}`);
    }

    if (/(^|\/)(\.env[^/]*|\.dev\.vars[^/]*|\.npmrc|[^/]*\.local\.json|[^/]*\.pem)$/.test(path)) {
      throw new Error(`Private configuration in package: ${path}`);
    }
  }
}

const packOne = Effect.fn(function* (
  name: (typeof packageNames)[number],
  version: string,
  directory: string,
) {
  const fs = yield* FileSystem.FileSystem;

  const result = yield* runNpm(`packages/${name}`, [
    "pack",
    "--json",
    "--ignore-scripts",
    "--pack-destination",
    resolve(directory),
  ]);

  const packed = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Packed))(result.stdout);
  const pkg = packed[0];

  if (
    packed.length !== 1 ||
    !pkg ||
    pkg.name !== `@podstead/${name}` ||
    pkg.version !== version ||
    pkg.filename !== `podstead-${name}-${version}.tgz`
  ) {
    return yield* Effect.fail(new Error(`Unexpected packed identity for ${name}.`));
  }

  yield* Effect.try(() => validateFiles(pkg.files));
  const bytes = yield* fs.readFile(join(directory, pkg.filename));
  const integrity = `sha512-${digest(bytes, "sha512")}`;

  if (integrity !== pkg.integrity) {
    return yield* Effect.fail(new Error(`npm integrity mismatch for ${name}.`));
  }

  if (name === "sdk" || name === "ui") {
    const embedded = yield* fs.readFile(join("packages/cli/dist/packages", pkg.filename));

    if (digest(bytes) !== digest(embedded)) {
      return yield* Effect.fail(
        new Error(`Rebuild CLI: embedded ${name} package differs from release.`),
      );
    }
  }

  return { name: pkg.name, filename: pkg.filename, integrity, sha256: digest(bytes) };
});

export const prepareArtifacts = Effect.fn(function* (input: string, directory: string) {
  const version = yield* validateSource(input);
  const commit = yield* sourceCommit();
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(directory);
  const packages = [];

  for (const name of packageNames) {
    packages.push(yield* packOne(name, version, directory));
  }

  const notes = yield* fs.readFile(`docs/releases/${version}.md`);
  yield* fs.writeFile(join(directory, "release-notes.md"), notes);
  const manifest = { format: 1, version, commit, notesSha256: digest(notes), packages };
  yield* fs.writeFileString(
    join(directory, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );

  return yield* verifyArtifacts(directory);
});

export const verifyArtifacts = Effect.fn(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;

  const manifest = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Manifest))(
    yield* fs.readFileString(join(directory, "manifest.json")),
  );

  if (manifest.packages.length !== packageNames.length) {
    return yield* Effect.fail(
      new Error(`Release must contain exactly ${packageNames.length} packages.`),
    );
  }

  for (const [index, name] of packageNames.entries()) {
    const pkg = manifest.packages[index];

    if (
      !pkg ||
      pkg.name !== `@podstead/${name}` ||
      pkg.filename !== `podstead-${name}-${manifest.version}.tgz`
    ) {
      return yield* Effect.fail(new Error("Release package identities or order do not match."));
    }

    const bytes = yield* fs.readFile(join(directory, pkg.filename));

    if (digest(bytes) !== pkg.sha256 || `sha512-${digest(bytes, "sha512")}` !== pkg.integrity) {
      return yield* Effect.fail(new Error(`Release artifact changed: ${pkg.filename}`));
    }
  }

  if (digest(yield* fs.readFile(join(directory, "release-notes.md"))) !== manifest.notesSha256) {
    return yield* Effect.fail(new Error("Release notes changed after preparation."));
  }

  const files = yield* fs.readDirectory(directory);

  const expected = [
    "manifest.json",
    "release-notes.md",
    ...manifest.packages.map((pkg) => pkg.filename),
  ];

  if (files.length !== expected.length || files.some((file) => !expected.includes(file))) {
    return yield* Effect.fail(new Error("Unexpected files in release artifact directory."));
  }

  return manifest;
});
