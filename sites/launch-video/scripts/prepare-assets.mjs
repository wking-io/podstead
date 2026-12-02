import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";

const source = new URL("../../landing/", import.meta.url);

const output = new URL("../public/site/", import.meta.url);

await rm(output, { recursive: true, force: true });

await mkdir(output, { recursive: true });

for (const name of ["fonts", "themes/original"]) {
  await cp(new URL(`public/${name}/`, source), new URL(`${name}/`, output), { recursive: true });
}

const artwork = await readFile(new URL("src/artwork.ts", source), "utf8");

const matches = Array.from(
  artwork.matchAll(
    /file: "([^"]+)",\s*x: ([\d.-]+),\s*y: ([\d.-]+),\s*width: ([\d.-]+),\s*height: ([\d.-]+)/g,
  ),
);

if (matches.length !== 16) {
  throw new Error("Expected the landing page's sixteen wordmark layers.");
}

const layers = matches.map((match) => ({
  file: match[1],
  x: Number(match[2]),
  y: Number(match[3]),
  width: Number(match[4]),
  height: Number(match[5]),
}));

await writeFile(
  new URL("../src/wordmark-data.ts", import.meta.url),
  `export const wordmarkLayers = ${JSON.stringify(layers, null, 2)};\n`,
);
