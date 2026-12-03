import { build } from "esbuild";
import { chromium } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { maskPng } from "./mask-png.mjs";
import { writeGeneratedAsset } from "./write-generated-asset.mjs";

const inkfield = await build({
  entryPoints: [fileURLToPath(new URL("../vendor/inkfield/src/landing/index.js", import.meta.url))],
  outfile: fileURLToPath(new URL("../vendor/inkfield/dist/index.js", import.meta.url)),
  bundle: true,
  format: "esm",
  platform: "browser",
  minify: true,
  write: false,
});

await writeGeneratedAsset(
  new URL("../vendor/inkfield/dist/index.js", import.meta.url),
  inkfield.outputFiles[0].contents,
);

const bundle = await build({
  entryPoints: [fileURLToPath(new URL("../src/artwork-frames.ts", import.meta.url))],
  bundle: true,
  format: "iife",
  globalName: "preparedArtwork",
  platform: "browser",
  write: false,
});

const stillFormats = {
  agent: { size: 520, levels: 16 },
  sink: { size: 450, levels: 8 },
  reaper: { size: 450, levels: 8 },
  cloud: { size: 450, levels: 8 },
};

const browser = await chromium.launch();

try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const { drawings, stills } = await page.evaluate((stillFormats) => {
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

    function stillMask({ size, levels }) {
      const still = document.createElement("canvas");
      still.width = size;
      still.height = Math.round((size * canvas.height) / canvas.width);
      const context = still.getContext("2d");
      context.imageSmoothingQuality = "high";
      context.drawImage(canvas, 0, 0, still.width, still.height);

      return { ...alphaMask(still, levels), levels };
    }

    const stills = {};

    const frames = Object.entries(window.preparedArtwork.artworkFrames).map(([name, drawing]) => ({
      name,
      frames: Array.from({ length: drawing.frames }, (_, frame) => {
        window.preparedArtwork.drawArtworkFrame(canvas, name, frame);

        if (frame === 0 && stillFormats[name]) {
          stills[name] = stillMask(stillFormats[name]);
        }

        return alphaMask();
      }),
    }));

    window.preparedArtwork.drawAgentStill(canvas);
    stills.agent = stillMask(stillFormats.agent);

    return { drawings: frames, stills };
  }, stillFormats);

  const output = new URL("../public/artwork/frames/", import.meta.url);
  const generated = new URL("../src/generated/", import.meta.url);

  if (process.env.PODSTEAD_KEEP_ARTWORK_FRAMES !== "1") {
    await rm(output, { recursive: true, force: true });
  }

  await mkdir(output, { recursive: true });
  await mkdir(generated, { recursive: true });
  const manifest = {};

  async function writeMask(name, bytes) {
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
    const filename = `${name}-${hash}.png`;
    await writeGeneratedAsset(new URL(filename, output), bytes);

    return `/artwork/frames/${filename}`;
  }

  for (const drawing of drawings) {
    manifest[drawing.name] = [];

    for (const [index, encoded] of drawing.frames.entries()) {
      const bytes = maskPng(encoded);
      manifest[drawing.name].push(await writeMask(`${drawing.name}-${index}`, bytes));
    }
  }

  const stillUrls = Object.fromEntries(
    Object.keys(stillFormats).map((name) => [
      name,
      `data:image/png;base64,${maskPng(stills[name], stills[name].levels).toString("base64")}`,
    ]),
  );

  await writeGeneratedAsset(new URL("artwork-frames.json", generated), JSON.stringify(manifest));
  await writeGeneratedAsset(new URL("artwork-stills.json", generated), JSON.stringify(stillUrls));
} finally {
  await browser.close();
}
