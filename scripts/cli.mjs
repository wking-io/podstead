import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { parse, printParseErrorCode } from "jsonc-parser";

export const root = fileURLToPath(new URL("../", import.meta.url));

export async function readConfig(path) {
  const errors = [];
  const config = parse(await readFile(path, "utf8"), errors, { allowTrailingComma: true });

  if (errors.length) {
    throw new Error(`Invalid ${path}: ${printParseErrorCode(errors[0].error)}`);
  }

  return config;
}

export async function wrangler(args, { capture = false, input, env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url)),
        ...args,
      ],
      {
        cwd: root,
        env: { ...process.env, WRANGLER_SEND_METRICS: "false", ...env },
        stdio: [
          input !== undefined ? "pipe" : "inherit",
          capture ? "pipe" : "inherit",
          capture ? "pipe" : "inherit",
        ],
      },
    );

    let output = "";

    if (capture) {
      child.stdout.on("data", (d) => (output += d));
      child.stderr.on("data", (d) => (output += d));
    }

    if (input !== undefined) {
      child.stdin.end(input);
    }

    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve(output)
        : reject(
            new Error(
              `Wrangler ${args.slice(0, 3).join(" ")} failed (exit ${code}).${capture ? `\n${output}` : ""}`,
            ),
          ),
    );
  });
}
