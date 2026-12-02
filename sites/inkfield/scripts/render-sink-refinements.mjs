import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const output = "outputs/sink-refinements";

await mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const page = await browser.newPage({
    viewport: { width: 1500, height: 1150 },
  });

  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/");

  const result = await page.evaluate(async () => {
    const { render } = await import("/src/engine/renderer.js");

    const { SINK_REFINEMENTS: SINK_STUDIES } =
      await import("/src/art/sink-refinements.js");

    const { SINK_STUDIES: originals } =
      await import("/src/art/sink-studies.js");

    const original = originals.find((study) => study.id === "sink-d");

    const pngs = {},
      validation = [],
      recipes = [];

    for (const study of [
      ...SINK_STUDIES,
      {
        id: "d-reference",
        build: original.build,
        settings: original.settings,
      },
    ]) {
      const scene = study.build();
      const canvas = document.createElement("canvas");
      render(canvas, scene, {
        ...study.settings,
        paper: "transparent",
        scale: 1,
      });
      pngs[`${study.id}-black`] = canvas.toDataURL().split(",")[1];
      const repeated = document.createElement("canvas");
      render(repeated, study.build(), {
        ...study.settings,
        paper: "transparent",
        scale: 1,
      });

      const pixels = canvas
        .getContext("2d")
        .getImageData(0, 0, canvas.width, canvas.height).data;

      const strokes = scene.marks.filter((mark) => mark.kind === "stroke");

      let colored = 0,
        inkPixels = 0;

      for (let i = 0; i < pixels.length; i += 4)
        {if (pixels[i + 3]) {
          inkPixels++;

          if (pixels[i] || pixels[i + 1] || pixels[i + 2]) {colored++;}
        }}

      validation.push({
        id: study.id,
        marks: scene.marks.length,
        colored,
        inkPixels,
        cornerAlpha: pixels[3],
        uniform: strokes.every(
          (mark) => mark.uniform && mark.width === strokes[0].width,
        ),
        deterministic: canvas.toDataURL() === repeated.toDataURL(),
      });

      if (study.id === "d-reference") {continue;}

      const context = canvas.getContext("2d");
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#f9f3e5";
      context.fillRect(0, 0, canvas.width, canvas.height);
      pngs[`${study.id}-paper`] = canvas.toDataURL().split(",")[1];
      render(canvas, scene, {
        ...study.settings,
        paper: "transparent",
        scale: 3,
      });
      pngs[`${study.id}-transparent`] = canvas.toDataURL().split(",")[1];

      const themed = {
        ...scene,
        marks: scene.marks.map((mark) => ({
          ...mark,
          color: mark.color === "paper" ? "paper" : "#A60079",
        })),
      };

      render(canvas, themed, {
        ...study.settings,
        paper: "transparent",
        scale: 1,
      });
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#FF4ECF";
      context.fillRect(0, 0, canvas.width, canvas.height);
      pngs[`${study.id}-pink`] = canvas.toDataURL().split(",")[1];
      recipes.push({ id: study.id, settings: study.settings, scene });
    }

    const sheet = document.createElement("canvas");
    sheet.width = 1980;
    sheet.height = 1570;
    const ctx = sheet.getContext("2d");
    ctx.fillStyle = "#f9f3e5";
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.fillStyle = "#181915";
    ctx.font = "600 36px system-ui";
    ctx.fillText("FIVE REFINEMENTS / D + B", 50, 62);
    ctx.font = "21px system-ui";
    ctx.fillStyle = "#69685e";
    ctx.fillText(
      "D’s lettering + two side handles + a centered faucet + B’s angular water.",
      50,
      100,
    );

    for (const [i, study] of SINK_STUDIES.entries()) {
      const x = i < 3 ? 30 + i * 650 : 355 + (i - 3) * 650,
        y = 140 + Math.floor(i / 3) * 700;

      ctx.fillStyle = "#181915";
      ctx.font = "600 26px system-ui";
      ctx.fillText(
        `${study.letter}  /  ${study.label.toUpperCase()}`,
        x + 24,
        y + 30,
      );
      const img = new Image();
      img.src = `data:image/png;base64,${pngs[`${study.id}-black`]}`;
      await img.decode();
      ctx.drawImage(img, x + 35, y + 50, 550, 605);
      ctx.strokeStyle = "#d8d1c2";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 20, y + 679);
      ctx.lineTo(x + 600, y + 679);
      ctx.stroke();
    }

    pngs["comparison"] = sheet.toDataURL().split(",")[1];

    return { pngs, validation, recipes };
  });

  for (const item of result.validation) {
    assert.equal(item.colored, 0, item.id);
    assert.equal(item.cornerAlpha, 0, item.id);
    assert.equal(item.uniform, true, item.id);
    assert.equal(item.deterministic, true, item.id);
    assert.ok(item.inkPixels > 10_000, item.id);
  }

  assert.deepEqual(errors, []);

  for (const [name, data] of Object.entries(result.pngs))
    {await writeFile(`${output}/${name}.png`, Buffer.from(data, "base64"));}

  for (const recipe of result.recipes)
    {await writeFile(
      `${output}/${recipe.id}-scene.json`,
      JSON.stringify(recipe),
    );}

  await writeFile(
    `${output}/verification.json`,
    JSON.stringify({ candidates: result.validation, errors }, null, 2),
  );
  console.log(JSON.stringify(result.validation, null, 2));
} finally {
  await browser.close();
}
