import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = await mkdtemp(join(tmpdir(), "podstead-benchmark-"));

const child = spawn(
  process.execPath,
  [
    "node_modules/wrangler/bin/wrangler.js",
    "dev",
    "--assets",
    "./public",
    "--port",
    "8788",
    "--persist-to",
    directory,
    "--var",
    "PUBLIC_BASE_URL:http://localhost:8788/local",
  ],
  { stdio: "inherit" },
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
