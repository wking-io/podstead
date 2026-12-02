import { mkdir } from "node:fs/promises";
import { bundle } from "@remotion/bundler";
import { ensureBrowser, selectComposition, renderStill } from "@remotion/renderer";

await ensureBrowser();

const serveUrl = await bundle({ entryPoint: "src/index.ts", publicDir: "public" });

const id = process.argv.includes("--vertical") ? "PodsteadLaunchVertical" : "PodsteadLaunch";

const composition = await selectComposition({ serveUrl, id });

const output = `out/stills/${id}`;

await mkdir(output, { recursive: true });

for (const frame of [28, 67, 79, 117, 219, 324, 408, 500]) {
  await renderStill({
    serveUrl,
    composition,
    frame,
    output: `${output}/${String(frame).padStart(3, "0")}.png`,
    scale: 0.6,
    chromiumOptions: { gl: "angle" },
  });

  process.stdout.write(`Rendered ${id} frame ${frame}\n`);
}
