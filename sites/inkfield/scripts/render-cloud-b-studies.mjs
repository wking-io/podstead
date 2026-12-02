import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const output = "outputs/cloud-b-studies";

await mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/");

  const result = await page.evaluate(async () => {
    const { render } = await import("/src/engine/renderer.js");
    const { CLOUD_B_STUDIES } = await import("/src/art/cloud-b-studies.js");
    const pngs = {};
    const validation = [];
    const recipes = [];

    for (const study of CLOUD_B_STUDIES) {
      const scene = study.build();
      const canvas = document.createElement("canvas");
      const settings = { ...study.settings, paper: "transparent", scale: 1 };
      render(canvas, scene, settings);
      pngs[`${study.id}-black`] = canvas.toDataURL().split(",")[1];
      const repeated = document.createElement("canvas");
      render(repeated, study.build(), settings);

      const pixels = canvas
        .getContext("2d")
        .getImageData(0, 0, canvas.width, canvas.height).data;

      let colored = 0;
      let inkPixels = 0;

      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3]) {
          inkPixels++;

          if (pixels[i] || pixels[i + 1] || pixels[i + 2]) {
            colored++;
          }
        }
      }

      const strokes = scene.marks.filter((mark) => mark.kind === "stroke");
      validation.push({
        id: study.id,
        marks: scene.marks.length,
        colored,
        inkPixels,
        cornerAlpha: pixels[3],
        uniform: strokes.every((mark) => mark.uniform && mark.width === 4.65),
        deterministic: canvas.toDataURL() === repeated.toDataURL(),
        inBounds: scene.marks.every((mark) =>
          mark.points.every(
            ([x, y]) =>
              x > 10 && y > 10 && x < scene.width - 10 && y < scene.height - 10,
          ),
        ),
      });
      const context = canvas.getContext("2d");
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#f9f3e5";
      context.fillRect(0, 0, canvas.width, canvas.height);
      pngs[`${study.id}-paper`] = canvas.toDataURL().split(",")[1];
      render(canvas, scene, { ...settings, scale: 3 });
      pngs[`${study.id}-transparent`] = canvas.toDataURL().split(",")[1];

      const themed = {
        ...scene,
        marks: scene.marks.map((mark) => ({
          ...mark,
          color: mark.color === "paper" ? "paper" : "#a60079",
        })),
      };

      render(canvas, themed, settings);
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#ff4ecf";
      context.fillRect(0, 0, canvas.width, canvas.height);
      pngs[`${study.id}-pink`] = canvas.toDataURL().split(",")[1];
      recipes.push({ id: study.id, settings: study.settings, scene });
    }

    const { reaper } = await import("/src/art/reaper.js");
    const { SINK_REFINEMENTS } = await import("/src/art/sink-refinements.js");

    for (const [name, scene] of [
      ["reaper", reaper()],
      [
        "sink",
        SINK_REFINEMENTS.find((study) => study.id === "sink-d2").build(),
      ],
    ]) {
      const canvas = document.createElement("canvas");
      render(canvas, scene, {
        ...CLOUD_B_STUDIES[0].settings,
        paper: "transparent",
        scale: 1,
      });
      pngs[`${name}-reference-black`] = canvas.toDataURL().split(",")[1];
    }

    for (const palette of ["paper", "pink"]) {
      const canvas = document.createElement("canvas");
      canvas.width = 1280;
      canvas.height = 1540;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = palette === "paper" ? "#f9f3e5" : "#ff4ecf";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      for (const [index, study] of CLOUD_B_STUDIES.entries()) {
        const x = (index % 2) * 640;
        const y = Math.floor(index / 2) * 750;
        ctx.fillStyle = palette === "paper" ? "#1e1e1e" : "#a60079";
        ctx.font = "500 24px system-ui";
        ctx.fillText(`${study.letter} / ${study.label}`, x + 28, y + 43);
        const image = new Image();
        image.src = `data:image/png;base64,${pngs[`${study.id}-${palette}`]}`;
        await image.decode();
        ctx.drawImage(image, x + 20, y + 70, 600, 660);
      }

      pngs[`comparison-${palette}`] = canvas.toDataURL().split(",")[1];
    }

    return { pngs, validation, recipes };
  });

  for (const item of result.validation) {
    assert.equal(item.colored, 0, item.id);
    assert.equal(item.cornerAlpha, 0, item.id);
    assert.equal(item.uniform, true, item.id);
    assert.equal(item.deterministic, true, item.id);
    assert.equal(item.inBounds, true, item.id);
    assert.ok(item.inkPixels > 20_000, item.id);
  }

  assert.deepEqual(errors, []);

  for (const [name, data] of Object.entries(result.pngs)) {
    await writeFile(`${output}/${name}.png`, Buffer.from(data, "base64"));
  }

  for (const recipe of result.recipes) {
    await writeFile(
      `${output}/${recipe.id}-scene.json`,
      JSON.stringify(recipe),
    );
  }

  await writeFile(
    `${output}/verification.json`,
    JSON.stringify({ candidates: result.validation, errors }, null, 2),
  );
  console.log(JSON.stringify(result.validation, null, 2));
} finally {
  await browser.close();
}
