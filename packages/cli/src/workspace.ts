import { cp, mkdir, readFile, readdir, rename, writeFile, open, unlink } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";

const exec = promisify(execFile);

const packageRoot = fileURLToPath(new URL("../", import.meta.url).href);

const manifestSchema = z.object({
  name: z.literal("@podstead/cli"),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
});

const workspaceSchema = z.object({
  format: z.literal(1),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  status: z.enum([
    "preparing",
    "prepared",
    "installing",
    "ready",
    "preparation-failed",
    "install-failed",
  ]),
});

type Workspace = z.infer<typeof workspaceSchema>;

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

async function saveWorkspace(directory: string, state: Workspace) {
  const file = join(directory, "podstead.workspace.json");
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(state, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  await rename(temporary, file);
}

async function npm(directory: string, args: Array<string>) {
  return exec(process.platform === "win32" ? "npm.cmd" : "npm", args, {
    cwd: directory,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, npm_config_fund: "false" },
  });
}

async function preparePackages(directory: string, version: string) {
  const destination = join(directory, ".podstead/packages");
  await mkdir(destination, { recursive: true });

  for (const name of ["sdk", "ui"]) {
    await cp(
      join(packageRoot, `dist/packages/podstead-${name}-${version}.tgz`),
      join(destination, `podstead-${name}-${version}.tgz`),
      { force: false, errorOnExist: true },
    );
  }

  await npm(packageRoot, ["pack", "--ignore-scripts", "--pack-destination", destination]);
  const packageFile = join(directory, "package.json");

  const template = z
    .object({
      name: z.string(),
      private: z.literal(true),
      type: z.literal("module"),
      scripts: z.record(z.string(), z.string()),
      dependencies: z.record(z.string(), z.string()),
      devDependencies: z.record(z.string(), z.string()),
    })
    .parse(JSON.parse(await readFile(packageFile, "utf8")));

  for (const name of ["cli", "sdk", "ui"]) {
    template.dependencies[`@podstead/${name}`] =
      `file:.podstead/packages/podstead-${name}-${version}.tgz`;
  }

  await writeFile(packageFile, JSON.stringify(template, null, 2) + "\n");
}

export async function initializeWorkspace(path: string, skipInstall = false) {
  const directory = resolve(path);

  const manifest = manifestSchema.parse(
    JSON.parse(await readFile(join(packageRoot, "package.json"), "utf8")),
  );

  await mkdir(directory, { recursive: false });
  let state: Workspace = { format: 1, version: manifest.version, status: "preparing" };
  await saveWorkspace(directory, state);

  try {
    const template = join(packageRoot, "dist/workspace");

    for (const entry of await readdir(template)) {
      await cp(join(template, entry), join(directory, entry), {
        recursive: true,
        force: false,
        errorOnExist: true,
      });
    }

    await rename(join(directory, "gitignore"), join(directory, ".gitignore"));
    await preparePackages(directory, manifest.version);
    const prepared = transitionWorkspace(state, "prepared");
    await saveWorkspace(directory, prepared);
    state = prepared;
  } catch (error) {
    await saveWorkspace(directory, transitionWorkspace(state, "preparation-failed"));
    throw new Error(
      `Workspace preparation failed in ${directory}. Existing files were retained; inspect them before retrying in a new directory.`,
      { cause: error },
    );
  }

  return skipInstall ? { directory, ...state } : installWorkspace(directory);
}

export async function installWorkspace(path: string) {
  const directory = resolve(path);
  const lockPath = join(directory, ".podstead/install.lock");

  const lock = await acquireLock(lockPath);

  try {
    await lock.writeFile(
      JSON.stringify({ pid: process.pid, started: new Date().toISOString() }) + "\n",
    );

    return await installDependencies(directory);
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

async function acquireLock(lockPath: string) {
  try {
    return await open(lockPath, "wx", 0o600);
  } catch (error) {
    throw new Error(
      `Cannot acquire ${lockPath}. If another installation was interrupted, verify its recorded process has stopped before removing the lock.`,
      { cause: error },
    );
  }
}

async function installDependencies(directory: string) {
  const state = workspaceSchema.parse(
    JSON.parse(await readFile(join(directory, "podstead.workspace.json"), "utf8")),
  );

  const configured = z
    .object({ dependencies: z.record(z.string(), z.string()) })
    .parse(JSON.parse(await readFile(join(directory, "package.json"), "utf8")));

  for (const name of ["cli", "sdk", "ui"]) {
    if (
      configured.dependencies[`@podstead/${name}`] !==
      `file:.podstead/packages/podstead-${name}-${state.version}.tgz`
    ) {
      throw new Error(
        "The workspace package set changed. Review package.json before installing dependencies.",
      );
    }
  }

  const installing = transitionWorkspace(state, "installing");
  await saveWorkspace(directory, installing);

  try {
    await npm(directory, ["install"]);
    await npm(directory, ["run", "check"]);
    const ready = transitionWorkspace(installing, "ready");
    await saveWorkspace(directory, ready);

    return {
      directory,
      ...ready,
      preview: "npm run dev",
      connect: "podstead connect URL --token-file FILE",
    };
  } catch (error) {
    await saveWorkspace(directory, transitionWorkspace(installing, "install-failed"));
    throw new Error(
      `Workspace dependency installation or checks failed. Review the files in ${directory}, then retry with podstead workspace install ${JSON.stringify(directory)}.`,
      { cause: error },
    );
  }
}
