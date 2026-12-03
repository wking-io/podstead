import { build } from "esbuild";
import { chromium } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { maskPng } from "./mask-png.mjs";

await build({
  entryPoints: [fileURLToPath(new URL("../vendor/inkfield/src/landing/index.js", import.meta.url))],
  outfile: fileURLToPath(new URL("../vendor/inkfield/dist/index.js", import.meta.url)),
  bundle: true,
  format: "esm",
  platform: "browser",
  minify: true,
});

const bundle = await build({
  entryPoints: [fileURLToPath(new URL("../src/artwork-frames.ts", import.meta.url))],
  bundle: true,
  format: "iife",
  globalName: "preparedArtwork",
  platform: "browser",
  write: false,
});

const agentStill = { size: 520, levels: 16 };

const browser = await chromium.launch();

try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const { drawings, agent } = await page.evaluate((agentStill) => {
    const canvas = document.createElement("canvas");

    function alphaMask(source = canvas, levels = 256) {
      const pixels = source.getContext("2d").getImageData(0, 0, source.width, source.height).data;
      const alpha = new Uint8Array(source.width * source.height);
      const step = 255 / (levels - 1);

      for (let index = 0; index < alpha.length; index++) {
        if (pixels[index * 4] || pixels[index * 4 + 1] || pixels[index * 4 + 2]) {
          throw new Error("Prepared artwork requires monochrome black masks.");
        }

        alpha[index] = Math.round(Math.round(pixels[index * 4 + 3] / step) * step);
      }

      let bytes = "";

      for (let offset = 0; offset < alpha.length; offset += 32_768) {
        bytes += String.fromCharCode(...alpha.subarray(offset, offset + 32_768));
      }

      return { width: source.width, height: source.height, alpha: btoa(bytes) };
    }

    const frames = Object.entries(window.preparedArtwork.artworkFrames).map(([name, drawing]) => ({
      name,
      frames: Array.from({ length: drawing.frames }, (_, frame) => {
        window.preparedArtwork.drawArtworkFrame(canvas, name, frame);

        return alphaMask();
      }),
    }));

    window.preparedArtwork.drawAgentStill(canvas);
    const still = document.createElement("canvas");
    still.width = agentStill.size;
    still.height = Math.round((agentStill.size * canvas.height) / canvas.width);
    const context = still.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(canvas, 0, 0, still.width, still.height);

    return { drawings: frames, agent: alphaMask(still, agentStill.levels) };
  }, agentStill);

  const output = new URL("../public/artwork/frames/", import.meta.url);
  const generated = new URL("../src/generated/", import.meta.url);
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  await mkdir(generated, { recursive: true });
  const manifest = {};

  async function writeMask(name, bytes) {
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
    const filename = `${name}-${hash}.png`;
    await writeFile(new URL(filename, output), bytes);

    return `/artwork/frames/${filename}`;
  }

  for (const drawing of drawings) {
    manifest[drawing.name] = [];

    for (const [index, encoded] of drawing.frames.entries()) {
      const bytes = maskPng(encoded);
      manifest[drawing.name].push(await writeMask(`${drawing.name}-${index}`, bytes));
    }
  }

  const stills = {
    agent: `data:image/png;base64,${maskPng(agent).toString("base64")}`,
    sink: manifest.sink[0],
    reaper: manifest.reaper[0],
    cloud: manifest.cloud[0],
  };

  await writeFile(new URL("artwork-frames.json", generated), JSON.stringify(manifest));
  await writeFile(new URL("artwork-stills.json", generated), JSON.stringify(stills));
} finally {
  await browser.close();
}
