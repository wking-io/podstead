import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

await mkdir("outputs/reaper", { recursive: true });

const browser = await chromium.launch({ headless: true, channel: "chrome" });

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
    deviceScaleFactor: 1,
  });

  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/?scene=reaper");
  await page.waitForFunction(() => window.inkfield?.getStats()?.marks > 0);

  const images = await page.evaluate(async () => {
    const { render } = await import("/src/engine/index.js");
    const { reaper, REAPER_SETTINGS } = await import("/src/art/reaper.js");

    const scene = reaper(REAPER_SETTINGS),
      result = {};

    for (const [name, paper, scale] of [
      ["reaper-paper", "ivory", 2],
      ["reaper-transparent", "transparent", 3],
      ["reaper-preview", "ivory", 1],
    ]) {
      const canvas = document.createElement("canvas");
      const stats = render(canvas, scene, { ...REAPER_SETTINGS, paper, scale });

      if (paper === "transparent") {
        const d = canvas
          .getContext("2d")
          .getImageData(0, 0, canvas.width, canvas.height).data;

        let colored = 0,
          inkPixels = 0;

        for (let i = 0; i < d.length; i += 4)
          {if (d[i + 3]) {
            inkPixels++;

            if (d[i] || d[i + 1] || d[i + 2]) {colored++;}
          }}

        result.validation = {
          colored,
          inkPixels,
          cornerAlpha: d[3],
          marks: scene.marks.length,
          width: canvas.width,
          height: canvas.height,
        };
      }

      result[name] = {
        data: canvas.toDataURL("image/png").split(",")[1],
        stats,
      };
    }

    result.scene = scene;
    result.recipe = {
      format: "inkfield-recipe",
      version: 1,
      engine: "0.1.0",
      scene: "reaper",
      settings: REAPER_SETTINGS,
      text: "",
      accent: false,
      freehand: [],
    };

    return result;
  });

  assert.equal(
    images.validation.colored,
    0,
    "Only black RGB values may be deposited",
  );
  assert.equal(
    images.validation.cornerAlpha,
    0,
    "Background must be transparent",
  );
  assert.ok(images.validation.inkPixels > 10_000);

  for (const name of ["reaper-paper", "reaper-transparent", "reaper-preview"]) {
    await writeFile(
      `outputs/reaper/${name}.png`,
      Buffer.from(images[name].data, "base64"),
    );
    await writeFile(
      `outputs/reaper/${name.replace("reaper-", "reaper-clean-")}.png`,
      Buffer.from(images[name].data, "base64"),
    );
  }

  // A drop-in SVG container keeps the original dimensions while retaining real raster grain.
  // This is intentionally labeled as an embedded PNG, not editable vector paths.
  const wrapper = `<svg xmlns="http://www.w3.org/2000/svg" width="262" height="324" viewBox="0 0 262 324"><title>Reaper — hand-drawn black ink</title><desc>Single black ink with transparency. Contains a high-resolution PNG of the JavaScript dry-media rendering, rather than editable vector paths.</desc><image width="262" height="324" href="data:image/png;base64,${images["reaper-transparent"].data}"/></svg>`;
  await writeFile("outputs/reaper/reaper-hand-drawn.svg", wrapper);
  await writeFile("outputs/reaper/reaper-clean.svg", wrapper);
  await writeFile(
    "outputs/reaper/reaper-recipe.json",
    JSON.stringify(images.recipe, null, 2),
  );
  await writeFile(
    "outputs/reaper/reaper-scene.json",
    JSON.stringify(images.scene),
  );
  await page.screenshot({
    path: "outputs/reaper/workbench.png",
    fullPage: true,
  });

  const ui = await page.evaluate(() => ({
    scene: window.inkfield.getState().scene,
    dimensions: document.querySelector(".sheet-caption > span:last-child")
      .textContent,
    accentHidden: document.querySelector(".accent-switch").hidden,
  }));

  assert.equal(ui.scene, "reaper");
  assert.equal(ui.dimensions, "900 × 1113");
  assert.equal(ui.accentHidden, true);

  const svgSize = await page.evaluate(async () => {
    const image = new Image();
    image.src = "/outputs/reaper/reaper-hand-drawn.svg";
    await image.decode();

    return [image.naturalWidth, image.naturalHeight];
  });

  assert.deepEqual(svgSize, [262, 324]);
  assert.deepEqual(errors, []);

  const validation = {
    ...images.validation,
    errors,
    ui,
    svgSize,
    renderMs: images["reaper-transparent"].stats.ms,
  };

  await writeFile(
    "outputs/reaper/verification.json",
    JSON.stringify(validation, null, 2),
  );
  console.log(JSON.stringify(validation));
} finally {
  await browser.close();
}
