import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

await mkdir("outputs/sink", { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
  });

  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/?scene=sink");
  await page.waitForFunction(
    () =>
      window.inkfield?.getState().scene === "sink" &&
      window.inkfield?.getStats()?.marks > 0,
  );

  const result = await page.evaluate(async () => {
    const { render } = await import("/src/engine/renderer.js");
    const { sink, SINK_SETTINGS } = await import("/src/art/sink.js");
    const scene = sink();
    const canvas = document.createElement("canvas");
    const pngs = {};
    render(canvas, scene, { ...SINK_SETTINGS, paper: "transparent", scale: 3 });
    pngs["sink-transparent"] = canvas.toDataURL().split(",")[1];

    const pixels = canvas
      .getContext("2d")
      .getImageData(0, 0, canvas.width, canvas.height).data;

    let colored = 0,
      inkPixels = 0;

    for (let i = 0; i < pixels.length; i += 4) {
      if (!pixels[i + 3]) {continue;}

      inkPixels++;

      if (pixels[i] || pixels[i + 1] || pixels[i + 2]) {colored++;}
    }

    render(canvas, scene, { ...SINK_SETTINGS, paper: "ivory", scale: 1 });
    pngs["sink-paper"] = canvas.toDataURL().split(",")[1];

    const themeScene = {
      ...scene,
      marks: scene.marks.map((mark) => ({
        ...mark,
        color: mark.color === "paper" ? "paper" : "#A60079",
      })),
    };

    render(canvas, themeScene, {
      ...SINK_SETTINGS,
      paper: "transparent",
      scale: 1,
    });
    pngs["sink-theme-transparent"] = canvas.toDataURL().split(",")[1];
    const ctx = canvas.getContext("2d");
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#FF4ECF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    pngs["sink-preview"] = canvas.toDataURL().split(",")[1];

    const first = document.createElement("canvas"),
      second = document.createElement("canvas");

    render(first, scene, { ...SINK_SETTINGS, paper: "transparent", scale: 1 });
    render(second, sink(), {
      ...SINK_SETTINGS,
      paper: "transparent",
      scale: 1,
    });

    return {
      pngs,
      validation: {
        marks: scene.marks.length,
        inkPixels,
        colored,
        cornerAlpha: pixels[3],
        deterministic: first.toDataURL() === second.toDataURL(),
        uniform: scene.marks
          .filter((m) => m.kind === "stroke")
          .every((m) => m.uniform && m.width === scene.marks[0].width),
      },
      recipe: {
        format: "inkfield-recipe",
        version: 1,
        engine: "0.1.0",
        scene: "sink",
        settings: SINK_SETTINGS,
        text: "",
        accent: false,
        freehand: [],
      },
    };
  });

  assert.equal(result.validation.colored, 0);
  assert.equal(result.validation.cornerAlpha, 0);
  assert.equal(result.validation.deterministic, true);
  assert.equal(result.validation.uniform, true);
  assert.deepEqual(errors, []);

  for (const [name, data] of Object.entries(result.pngs))
    {await writeFile(`outputs/sink/${name}.png`, Buffer.from(data, "base64"));}

  await writeFile(
    "outputs/sink/sink-recipe.json",
    JSON.stringify(result.recipe, null, 2),
  );
  await writeFile(
    "outputs/sink/verification.json",
    JSON.stringify({ ...result.validation, errors }, null, 2),
  );
  await page.screenshot({ path: "outputs/sink/workbench.png", fullPage: true });
  console.log(result.validation);
} finally {
  await browser.close();
}
