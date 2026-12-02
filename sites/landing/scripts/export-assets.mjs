import { cp, rm } from "node:fs/promises";

const output = new URL("../dist/", import.meta.url);

const assets = new URL("../.cloudflare/output/v1/workers/default/assets/", import.meta.url);

await rm(output, { recursive: true, force: true });

await cp(assets, output, { recursive: true });
