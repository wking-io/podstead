import { readFile, writeFile } from "node:fs/promises";

const file = new URL("../node_modules/@cloudflare/nimbus-docs/dist/index.js", import.meta.url);

const source = await readFile(file, "utf8");

const before = 'const crossSpawn = createRequire(import.meta.url)("cross-spawn");';

const after = 'const { spawn: crossSpawn } = createRequire(import.meta.url)("cross-spawn");';

if (source.includes(before)) {
  await writeFile(file, source.replace(before, after));
} else if (!source.includes(after)) {
  throw new Error("Review Nimbus's cross-spawn import before updating the pinned dependency.");
}
