import { readFile, mkdir, open, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { parse } from "jsonc-parser";
import { readInstallation } from "../../../infra/config";
import { verifyInstallationHealth } from "./health";

export async function install(options: {
  file: string;
  plan: boolean;
  yes?: boolean;
  noInput?: boolean;
  legacyConfig?: string;
  stack?: string;
  validateOnly?: boolean;
}) {
  const [major, minor, patch] = process.versions.node.split(".").map(Number);
  if (major! < 24 || (major === 24 && (minor! < 11 || (minor === 11 && patch! < 1))))
    throw new Error("Installation requires Node.js 24.11.1 or newer.");
  const file = resolve(options.file);
  const config = readInstallation(file);
  if (config.adopt) {
    const old = parse(
      await readFile(resolve(options.legacyConfig ?? "wrangler.production.jsonc"), "utf8"),
    );
    const bucket = (binding: string) =>
      old.r2_buckets?.find((b: { binding: string }) => b.binding === binding)?.bucket_name;
    if (
      old.name !== config.name ||
      bucket("PUBLIC") !== config.publicBucket ||
      bucket("PRIVATE") !== config.privateBucket ||
      old.vars?.PUBLIC_BASE_URL !== `https://${config.mediaHost}`
    )
      throw new Error(
        "Adoption would change Worker, bucket, or public URL identity. Restore the existing names.",
      );
    if (
      old.vars?.ACCESS_TEAM_DOMAIN !== config.teamDomain ||
      !old.routes?.some((r: { pattern: string }) => r.pattern === config.studioHost)
    )
      throw new Error("Adoption must preserve the existing studio and Access organization.");
    for (const [binding, className] of [
      ["DIRECTORY", "Directory"],
      ["PODCASTS", "Podcast"],
    ])
      if (
        !old.durable_objects?.bindings?.some(
          (b: { name: string; class_name: string }) =>
            b.name === binding && b.class_name === className,
        )
      )
        throw new Error(`Cannot safely adopt ${binding}; expected existing ${className} class.`);
    if (
      !old.migrations?.some(
        (m: { tag: string; new_sqlite_classes?: string[] }) =>
          m.tag === "v1" &&
          m.new_sqlite_classes?.includes("Directory") &&
          m.new_sqlite_classes?.includes("Podcast"),
      )
    )
      throw new Error("Unknown Durable Object migration history. Adoption requires review.");
  }
  if (options.validateOnly)
    return {
      validated: true,
      name: config.name,
      stage: config.stage,
      adoption: config.adopt,
      livePlan: false,
    };
  await mkdir(".r2cast", { recursive: true, mode: 0o700 });
  let lock;
  try {
    lock = await open(".r2cast/install.lock", "wx", 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(
      "Another installation may be running. Verify its process before removing .r2cast/install.lock.",
    );
  }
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
    const child = spawn(process.execPath, args, {
      stdio: "inherit",
      env: { ...process.env, R2CAST_INSTALLATION: file },
    });
    const code = await new Promise<number>((accept, reject) => {
      child.on("error", reject);
      child.on("exit", (code) => accept(code ?? 1));
    });
    if (code)
      throw new Error(
        `Alchemy exited with status ${code}. State was retained; inspect the plan before retrying.`,
      );
    if (!options.plan) await verifyInstallationHealth(`https://${config.studioHost}`);
    return {
      applied: !options.plan,
      planned: options.plan,
      name: config.name,
      stage: config.stage,
      ...(!options.plan ? { health: "MCP discovery and owner route protection verified" } : {}),
    };
  } finally {
    await lock.close();
    await unlink(".r2cast/install.lock");
  }
}
