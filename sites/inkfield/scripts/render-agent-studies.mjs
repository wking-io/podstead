import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const output = "outputs/agent-studies";

await mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
  });

  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/");

  const result = await page.evaluate(async () => {
    const { render } = await import("/src/engine/renderer.js");
    const { AGENT_STUDIES } = await import("/src/art/agent-studies.js");

    const pngs = {},
      validation = [],
      recipes = [];

    for (const study of AGENT_STUDIES) {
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
        inkPixels = 0,
        borderPixels = 0;

      for (let i = 0; i < pixels.length; i += 4) {
        if (!pixels[i + 3]) {continue;}

        inkPixels++;

        if (pixels[i] || pixels[i + 1] || pixels[i + 2]) {colored++;}

        const x = (i / 4) % canvas.width,
          y = Math.floor(i / 4 / canvas.width);

        if (x < 5 || y < 5 || x >= canvas.width - 5 || y >= canvas.height - 5)
          {borderPixels++;}
      }

      validation.push({
        id: study.id,
        marks: scene.marks.length,
        inkPixels,
        colored,
        borderPixels,
        uniform: strokes.every(
          (mark) => mark.uniform && mark.width === strokes[0].width,
        ),
        deterministic: canvas.toDataURL() === repeated.toDataURL(),
      });
      const ctx = canvas.getContext("2d");
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#f9f3e5";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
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
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#FF4ECF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      pngs[`${study.id}-pink`] = canvas.toDataURL().split(",")[1];
      recipes.push({ id: study.id, settings: study.settings, scene });
    }

    for (const theme of ["paper", "pink"]) {
      const sheet = document.createElement("canvas");
      sheet.width = 1800;
      sheet.height = 1500;
      const ctx = sheet.getContext("2d");
      ctx.fillStyle = theme === "pink" ? "#FF4ECF" : "#f9f3e5";
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      ctx.fillStyle = theme === "pink" ? "#A60079" : "#181915";
      ctx.font = "600 34px system-ui";
      ctx.fillText("AGENT FIRST / SIX ROBOT STUDIES", 42, 58);
      ctx.font = "20px system-ui";
      ctx.fillText(
        "One ink · hand-drawn lettering · the same dry texture as the site illustrations",
        42,
        95,
      );

      for (const [i, study] of AGENT_STUDIES.entries()) {
        const x = 25 + (i % 3) * 592,
          y = 132 + Math.floor(i / 3) * 680;

        ctx.font = "600 23px system-ui";
        ctx.fillText(
          `${study.letter} / ${study.label.toUpperCase()}`,
          x + 20,
          y + 24,
        );
        const img = new Image();
        img.src = `data:image/png;base64,${pngs[`${study.id}-${theme}`]}`;
        await img.decode();
        ctx.drawImage(img, x + 20, y + 45, 540, 594);
      }

      pngs[theme === "pink" ? "comparison-pink" : "comparison"] = sheet
        .toDataURL()
        .split(",")[1];
    }

    return { pngs, validation, recipes };
  });

  for (const item of result.validation) {
    assert.equal(item.colored, 0, item.id);
    assert.equal(item.borderPixels, 0, item.id);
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
