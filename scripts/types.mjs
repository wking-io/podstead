import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import ts from "typescript";

const result = spawnSync(process.execPath, ["../../node_modules/cf/bin/cf", "workers", "types"], {
  stdio: "inherit",
  cwd: new URL("../apps/worker/", import.meta.url),
});

if (result.error) {
  throw result.error;
}

if (result.status !== 0) {
  throw new Error(`Cloudflare type generation failed: ${result.signal ?? result.status}`);
}

const declarations = (await readFile("apps/worker/.cloudflare/types/index.d.ts", "utf8")).replace(
  '"../../cloudflare.config"',
  '"./apps/worker/cloudflare.config"',
);

const source = ts.createSourceFile(
  "worker-configuration.d.ts",
  declarations,
  ts.ScriptTarget.Latest,
);

const printer = ts.createPrinter({ removeComments: true });

await writeFile("worker-configuration.d.ts", printer.printFile(source));
