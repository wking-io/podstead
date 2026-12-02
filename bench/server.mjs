import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = await mkdtemp(join(tmpdir(), "podstead-benchmark-"));

const child = spawn(
  process.execPath,
  ["../../node_modules/cf/bin/cf", "dev", "--mode", "browser"],
  {
    cwd: new URL("../apps/worker/", import.meta.url),
    stdio: "inherit",
    env: { ...process.env, PODSTEAD_STATE_DIR: directory },
  },
);

const stop = () => {
  child.kill("SIGTERM");
};

process.on("SIGTERM", stop);

process.on("SIGINT", stop);

try {
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 0;
} finally {
  process.off("SIGTERM", stop);
  process.off("SIGINT", stop);
  await rm(directory, { recursive: true, force: true });
}
