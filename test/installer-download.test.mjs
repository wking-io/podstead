import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const localServerPackages = ["vite", "@cloudflare/vite-plugin"];

const installer = JSON.parse(await readFile("packages/installer/package.json", "utf8"));

const installCommand = localServerPackages
  .map((name) => `${name}@${installer.devDependencies[name]}`)
  .join(" ");

await test("installer downloads skip the local server packages", () => {
  for (const name of localServerPackages) {
    assert.equal(installer.dependencies[name], undefined, name);
    assert.equal(installer.peerDependenciesMeta[name]?.optional, true, name);
    assert.ok(installer.peerDependencies[name], name);
  }
});

await test("installer shares one Effect runtime with Alchemy", () => {
  for (const name of ["effect", "@effect/platform-node"]) {
    assert.match(installer.dependencies[name], /^\^/, name);
  }
});

await test("local server docs install the pinned local server packages", async () => {
  for (const path of [
    "README.md",
    "packages/installer/README.md",
    "sites/docs/src/content/docs/start/local.mdx",
  ]) {
    assert.ok((await readFile(path, "utf8")).includes(installCommand), path);
  }
});
