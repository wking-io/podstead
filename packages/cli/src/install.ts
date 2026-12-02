import { mkdir, open, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { readInstallation } from "../../../infra/config";
import { verifyInstallationHealth } from "./health";

export type Installation =
  | { status: "planning" | "applying" | "checking" | "planned" | "ready" }
  | { status: "failed"; message: string };

export function transitionInstallation(
  state: Installation,
  event:
    { type: "exited"; code: number } | { type: "healthy" } | { type: "failed"; message: string },
): Installation {
  if (["planned", "ready", "failed"].includes(state.status)) {
    throw new Error(`Installation is already ${state.status}.`);
  }

  if (event.type === "failed") {
    return { status: "failed", message: event.message };
  }

  if (event.type === "exited" && (state.status === "planning" || state.status === "applying")) {
    if (event.code !== 0) {
      return {
        status: "failed",
        message: `Alchemy exited with status ${event.code}. State was retained; inspect the plan before retrying.`,
      };
    }

    return { status: state.status === "planning" ? "planned" : "checking" };
  }

  if (event.type === "healthy" && state.status === "checking") {
    return { status: "ready" };
  }

  throw new Error(`Cannot ${event.type} an installation in ${state.status}.`);
}

export async function install(options: {
  file: string;
  plan: boolean;
  yes?: boolean;
  noInput?: boolean;
  stack?: string;
  validateOnly?: boolean;
}) {
  assertSupportedNode();
  const file = resolve(options.file);
  const config = readInstallation(file);

  if (options.validateOnly) {
    return {
      validated: true,
      name: config.name,
      stage: config.stage,
      adoption: config.adopt,
      livePlan: false,
    };
  }

  await mkdir(".r2cast", { recursive: true, mode: 0o700 });
  const lock = await acquireInstallLock();

  try {
    await lock.writeFile(`${process.pid}\n`);
    const alchemy = fileURLToPath(new URL("../bin/cli.js", import.meta.resolve("alchemy")));

    const stack =
      options.stack ?? fileURLToPath(new URL("./deployment/alchemy.run.mjs", import.meta.url));

    const args = [
      alchemy,
      options.plan ? "plan" : "deploy",
      "--config",
      stack,
      "--stage",
      config.stage,
      ...(options.noInput ? ["--no-input"] : []),
      ...(!options.plan && options.yes ? ["--yes"] : []),
    ];

    let state: Installation = { status: options.plan ? "planning" : "applying" };

    const child = spawn(process.execPath, args, {
      stdio: "inherit",
      env: { ...process.env, PODSTEAD_INSTALLATION: file },
    });

    const code = await new Promise<number>((accept, reject) => {
      child.on("error", reject);
      child.on("exit", (code) => accept(code ?? 1));
    });

    state = transitionInstallation(state, { type: "exited", code });

    state = await verifyDeployment(state, `https://${config.studioHost}`);

    return {
      applied: state.status === "ready",
      planned: state.status === "planned",
      name: config.name,
      stage: config.stage,
      health:
        state.status === "ready" ? "MCP discovery and owner route protection verified" : undefined,
    };
  } finally {
    await lock.close();
    await unlink(".r2cast/install.lock");
  }
}

async function verifyDeployment(state: Installation, origin: string) {
  if (state.status === "checking") {
    try {
      await verifyInstallationHealth(origin);
      state = transitionInstallation(state, { type: "healthy" });
    } catch (error) {
      state = transitionInstallation(state, {
        type: "failed",
        message: error instanceof Error ? error.message : "Deployment health checks failed.",
      });
    }
  }

  if (state.status === "failed") {
    throw new Error(state.message);
  }

  return state;
}

function assertSupportedNode() {
  const [major, minor] = process.versions.node.split(".").map(Number);

  if (!((major === 24 && minor >= 22) || (major === 26 && minor >= 12))) {
    throw new Error("Installation requires Node.js 24.22+ (24.x) or 26.12+ (26.x).");
  }
}

async function acquireInstallLock() {
  try {
    return await open(".r2cast/install.lock", "wx", 0o600);
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "EEXIST") {
      throw error;
    }

    throw new Error(
      "Another installation may be running. Verify its process before removing .r2cast/install.lock.",
      { cause: error },
    );
  }
}
