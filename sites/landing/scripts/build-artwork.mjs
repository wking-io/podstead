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

const browser = await chromium.launch();

try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const { drawings, agent } = await page.evaluate(() => {
    const canvas = document.createElement("canvas");

    function alphaMask() {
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
    }

    const frames = Object.entries(window.preparedArtwork.artworkFrames).map(([name, drawing]) => ({
      name,
      frames: Array.from({ length: drawing.frames }, (_, frame) => {
        window.preparedArtwork.drawArtworkFrame(canvas, name, frame);

        return alphaMask();
      }),
    }));

    window.preparedArtwork.drawAgentStill(canvas);

    return { drawings: frames, agent: alphaMask() };
  });

  const output = new URL("../public/artwork/frames/", import.meta.url);
  const generated = new URL("../src/generated/", import.meta.url);
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  await mkdir(generated, { recursive: true });
  const manifest = {};
  const stills = {};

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

      if (index === 0 && drawing.name !== "slash") {
        stills[drawing.name] = await writeMask(`${drawing.name}-still`, bytes);
      }
    }
  }

  stills.agent = await writeMask("agent-still", maskPng(agent));

  await writeFile(new URL("artwork-frames.json", generated), JSON.stringify(manifest));
  await writeFile(new URL("artwork-stills.json", generated), JSON.stringify(stills));
} finally {
  await browser.close();
}
