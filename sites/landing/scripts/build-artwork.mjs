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

const browser = await chromium.launch();

try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const drawings = await page.evaluate(() => {
    const canvas = document.createElement("canvas");

    return Object.entries(window.preparedArtwork.artworkFrames).map(([name, drawing]) => ({
      name,
      frames: Array.from({ length: drawing.frames }, (_, frame) => {
        window.preparedArtwork.drawArtworkFrame(canvas, name, frame);
        const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
        const alpha = new Uint8Array(canvas.width * canvas.height);

        for (let index = 0; index < alpha.length; index++) {
          if (pixels[index * 4] || pixels[index * 4 + 1] || pixels[index * 4 + 2]) {
            throw new Error("Prepared artwork requires monochrome black masks.");
          }

          alpha[index] = pixels[index * 4 + 3];
        }

        let bytes = "";

        for (let offset = 0; offset < alpha.length; offset += 32_768) {
          bytes += String.fromCharCode(...alpha.subarray(offset, offset + 32_768));
        }

        return { width: canvas.width, height: canvas.height, alpha: btoa(bytes) };
      }),
    }));
  });

  const output = new URL("../public/artwork/frames/", import.meta.url);
  const generated = new URL("../src/generated/", import.meta.url);

  if (process.env.PODSTEAD_KEEP_ARTWORK_FRAMES !== "1") {
    await rm(output, { recursive: true, force: true });
  }

  await mkdir(output, { recursive: true });
  await mkdir(generated, { recursive: true });
  const manifest = {};

  for (const drawing of drawings) {
    manifest[drawing.name] = [];

    for (const [index, encoded] of drawing.frames.entries()) {
      const bytes = maskPng(encoded);
      const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
      const filename = `${drawing.name}-${index}-${hash}.png`;
      await writeGeneratedAsset(new URL(filename, output), bytes);
      manifest[drawing.name].push(`/artwork/frames/${filename}`);
    }
  }

  await writeGeneratedAsset(new URL("artwork-frames.json", generated), JSON.stringify(manifest));
} finally {
  await browser.close();
}
