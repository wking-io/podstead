import { z } from "zod";
import { readFile, mkdir, open, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { parse } from "jsonc-parser";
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
  legacyConfig?: string;
  stack?: string;
  validateOnly?: boolean;
}) {
  assertSupportedNode();
  const file = resolve(options.file);
  const config = readInstallation(file);

  if (config.adopt) {
    await validateAdoption(config, options.legacyConfig);
  }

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
      env: { ...process.env, R2CAST_INSTALLATION: file },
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
  const [major, minor, patch] = process.versions.node.split(".").map(Number);

  if (major < 24 || (major === 24 && (minor < 11 || (minor === 11 && patch < 1)))) {
    throw new Error("Installation requires Node.js 24.11.1 or newer.");
  }
}

const legacyWrangler = z.object({
  name: z.string().optional(),
  r2_buckets: z.array(z.object({ binding: z.string(), bucket_name: z.string() })).default([]),
  vars: z
    .object({ PUBLIC_BASE_URL: z.string().optional(), ACCESS_TEAM_DOMAIN: z.string().optional() })
    .default({}),
  routes: z.array(z.object({ pattern: z.string() })).default([]),
  durable_objects: z
    .object({
      bindings: z.array(z.object({ name: z.string(), class_name: z.string() })).default([]),
    })
    .default({ bindings: [] }),
  migrations: z
    .array(z.object({ tag: z.string(), new_sqlite_classes: z.array(z.string()).default([]) }))
    .default([]),
});

async function validateAdoption(
  config: ReturnType<typeof readInstallation>,
  legacyConfig: string | undefined,
) {
  const old = legacyWrangler.parse(
    parse(await readFile(resolve(legacyConfig ?? "wrangler.production.jsonc"), "utf8")),
  );

  const bucket = (binding: string) =>
    old.r2_buckets.find((b) => b.binding === binding)?.bucket_name;

  if (
    old.name !== config.name ||
    bucket("PUBLIC") !== config.publicBucket ||
    bucket("PRIVATE") !== config.privateBucket ||
    old.vars.PUBLIC_BASE_URL !== `https://${config.mediaHost}`
  ) {
    throw new Error(
      "Adoption would change Worker, bucket, or public URL identity. Restore the existing names.",
    );
  }

  if (
    old.vars.ACCESS_TEAM_DOMAIN !== config.teamDomain ||
    !old.routes.some((r) => r.pattern === config.studioHost)
  ) {
    throw new Error("Adoption must preserve the existing studio and Access organization.");
  }

  for (const [binding, className] of [
    ["DIRECTORY", "Directory"],
    ["PODCASTS", "Podcast"],
  ]) {
    if (
      !old.durable_objects.bindings.some((b) => b.name === binding && b.class_name === className)
    ) {
      throw new Error(`Cannot safely adopt ${binding}; expected existing ${className} class.`);
    }
  }

  if (
    !old.migrations.some(
      (m) =>
        m.tag === "v1" &&
        m.new_sqlite_classes.includes("Directory") &&
        m.new_sqlite_classes.includes("Podcast"),
    )
  ) {
    throw new Error("Unknown Durable Object migration history. Adoption requires review.");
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
