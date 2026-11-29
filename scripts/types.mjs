import { spawnSync } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import ts from "typescript";

const path = `.worker-configuration-${randomUUID()}.d.ts`;

try {
  const result = spawnSync(
    process.execPath,
    ["node_modules/wrangler/bin/wrangler.js", "types", path, "--strict-vars", "false"],
    { stdio: "inherit" },
  );

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(`Wrangler type generation failed: ${result.signal ?? result.status}`);
  }

  const source = ts.createSourceFile(path, await readFile(path, "utf8"), ts.ScriptTarget.Latest);
  const printer = ts.createPrinter({ removeComments: true });

  await writeFile("worker-configuration.d.ts", printer.printFile(source));
} finally {
  await rm(path, { force: true });
}
