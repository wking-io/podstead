import { build } from "esbuild";
import { chromium } from "@playwright/test";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execute = promisify(execFile);

const root = fileURLToPath(new URL("../", import.meta.url));

const output = join(root, "public/social");

const origin = "https://podstead-social.test";

const fps = 30;

const seconds = 6;

const stillOnly = process.argv.includes("--still");

const html =
  '<!doctype html><html lang="en" data-theme="original"><head><meta charset="utf-8"><link rel="stylesheet" href="/scene.css"></head><body></body></html>';

const mime = { ".svg": "image/svg+xml", ".png": "image/png", ".ttf": "font/ttf" };

async function serveAsset(route, bundle, stylesheet) {
  const path = new URL(route.request().url()).pathname;

  if (path === "/") {
    await route.fulfill({ contentType: "text/html", body: html });
  } else if (path === "/scene.js") {
    await route.fulfill({ contentType: "text/javascript", body: bundle });
  } else if (path === "/scene.css") {
    await route.fulfill({ contentType: "text/css", body: stylesheet });
  } else {
    const publicRoot = join(root, "public");
    const file = resolve(publicRoot, `.${decodeURIComponent(path)}`);

    if (!file.startsWith(publicRoot + sep)) {
      await route.fulfill({ status: 404 });

      return;
    }

    await route.fulfill({
      contentType: mime[extname(file)] ?? "application/octet-stream",
      body: await readFile(file),
    });
  }
}

async function renderAt(page, time) {
  await page.evaluate(`import('/scene.js').then(scene => scene.renderSocialFrame(${time}))`);
}

async function frameHashes(page) {
  const drawings = await page
    .locator("canvas")
    .evaluateAll((canvases) =>
      canvases.map((canvas) => ({ name: canvas.className, pixels: canvas.toDataURL() })),
    );

  return Object.fromEntries(
    drawings.map(({ name, pixels }) => [name, createHash("sha256").update(pixels).digest("hex")]),
  );
}

async function record(page, frames, still) {
  const seen = new Map();

  for (let frame = 0; frame < fps * seconds; frame++) {
    await renderAt(page, (frame * 1000) / fps);
    await page.screenshot({ path: join(frames, `${String(frame).padStart(4, "0")}.png`) });

    if (frame % 5 === 0) {
      const hashes = await frameHashes(page);

      for (const [name, hash] of Object.entries(hashes)) {
        if (!seen.has(name)) {
          seen.set(name, new Set());
        }

        seen.get(name).add(hash);
      }
    }

    if (frame % fps === 0) {
      process.stdout.write(`Rendered ${frame / fps + 1}/${seconds} seconds\n`);
    }
  }

  await renderAt(page, seconds * 1000);

  if (!still.equals(await page.screenshot())) {
    throw new Error("The animation does not return to the exact first frame.");
  }

  for (const [name, hashes] of seen) {
    if (hashes.size < 3) {
      throw new Error(`Missing motion in ${name}.`);
    }
  }

  return Object.fromEntries(Array.from(seen, ([name, hashes]) => [name, hashes.size]));
}

async function main() {
  const { outputFiles } = await build({
    entryPoints: [join(root, "scripts/social/scene.ts")],
    outfile: "scene.js",
    bundle: true,
    format: "esm",
    platform: "browser",
    write: false,
  });

  const bundle = outputFiles[0].text;
  const stylesheet = await readFile(join(root, "scripts/social/scene.css"), "utf8");
  const frames = await mkdtemp(join(tmpdir(), "podstead-social-"));
  const browser = await chromium.launch();

  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 630 },
      deviceScaleFactor: 1,
    });

    const errors = [];

    page.on("pageerror", (error) => errors.push(error.message));
    await page.route(`${origin}/**`, (route) => serveAsset(route, bundle, stylesheet));
    await page.goto(origin);
    await page.evaluate("import('/scene.js').then(scene => scene.prepareSocialScene())");

    const still = await page.screenshot({ path: join(frames, "poster.png") });

    await mkdir(output, { recursive: true });

    if (stillOnly) {
      await cp(join(frames, "poster.png"), join(output, "podstead-og.png"));
      process.stdout.write("Static preview rendered.\n");

      return;
    }

    const motion = await record(page, frames, still);
    const movie = join(frames, "podstead-og.mp4");

    await execute("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-framerate",
      String(fps),
      "-i",
      join(frames, "%04d.png"),
      "-frames:v",
      String(fps * seconds),
      "-an",
      "-c:v",
      "libx264",
      "-preset",
      "slow",
      "-crf",
      "17",
      "-vf",
      "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
      "-color_primaries",
      "bt709",
      "-color_trc",
      "bt709",
      "-colorspace",
      "bt709",
      "-color_range",
      "tv",
      "-movflags",
      "+faststart",
      movie,
    ]);

    if (errors.length) {
      throw new Error(errors.join("\n"));
    }

    await cp(join(frames, "poster.png"), join(output, "podstead-og.png"));
    await cp(movie, join(output, "podstead-og.mp4"));
    process.stdout.write(
      `Created 1200 × 630 PNG and ${seconds}s MP4. Exact loop verified. Motion frames: ${JSON.stringify(motion)}\n`,
    );
  } finally {
    await browser.close();
    await rm(frames, { recursive: true, force: true });
  }
}

await main();
