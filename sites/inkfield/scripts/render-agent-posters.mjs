import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const output = "outputs/agent-poster-variations";

await mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/agent-head.html");
  await page.waitForFunction(() => Boolean(window.agentHead));

  const result = await page.evaluate(async () => {
    const { createAgentComposition } =
      await import("/src/engine/agent-composition.js");

    const { DISPLAY_LAYOUTS, POSTER_LAYOUTS } =
      await import("/src/art/agent-display-lettering.js");

    const layouts = [
      { ...DISPLAY_LAYOUTS[2], number: "REF", name: "Previous spacing" },
      ...POSTER_LAYOUTS,
    ];

    const images = {},
      validation = [],
      previews = new Map();

    const save = (name, canvas) =>
      (images[name] = canvas.toDataURL().split(",")[1]);

    function cropBounds(canvas) {
      const data = canvas
        .getContext("2d")
        .getImageData(0, 0, canvas.width, canvas.height).data;

      let left = canvas.width,
        top = canvas.height,
        right = 0,
        bottom = 0;

      for (let y = 0; y < canvas.height; y++)
        {for (let x = 0; x < canvas.width; x++) {
          if (data[(y * canvas.width + x) * 4 + 3] > 20) {
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x);
            bottom = Math.max(bottom, y);
          }
        }}

      return {
        x: Math.max(0, left - 36),
        y: Math.max(0, top - 36),
        width: Math.min(canvas.width, right + 37) - Math.max(0, left - 36),
        height: Math.min(canvas.height, bottom + 37) - Math.max(0, top - 36),
        edges: [
          left,
          top,
          canvas.width - 1 - right,
          canvas.height - 1 - bottom,
        ],
      };
    }

    function checkLayers(art, layers) {
      const pixels = (canvas) =>
        canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height)
          .data;

      const a = pixels(art),
        mask = pixels(layers.silhouette),
        front = pixels(layers.foreground),
        back = pixels(layers.text);

      let mismatch = 0,
        overlap = 0,
        wrongInk = 0;

      for (let i = 0; i < a.length; i += 4) {
        if (mask[i + 3] === 255) {
          if (a[i + 3] !== front[i + 3]) {mismatch++;}

          if (back[i + 3] > 20) {overlap++;}
        }

        if (
          a[i + 3] === 255 &&
          (a[i] !== 22 || a[i + 1] !== 22 || a[i + 2] !== 22)
        )
          {wrongInk++;}
      }

      return { mismatch, overlap, wrongInk };
    }

    for (const layout of layouts) {
      const art = document.createElement("canvas");
      const renderer = createAgentComposition(art, layout);
      const layers = renderer.render();
      const checks = checkLayers(art, layers);
      const crop = cropBounds(art);
      validation.push({ id: layout.id, ...checks, edgeMargins: crop.edges });
      save(`${layout.number}-${layout.id}-transparent`, art);

      for (const [theme, bg, ink] of [
        ["paper", "#f9f3e5", "#161616"],
        ["pink", "#FF4ECF", "#A60079"],
      ]) {
        const preview = document.createElement("canvas");
        preview.width = art.width;
        preview.height = art.height;
        const ctx = preview.getContext("2d");
        ctx.drawImage(art, 0, 0);
        ctx.globalCompositeOperation = "source-in";
        ctx.fillStyle = ink;
        ctx.fillRect(0, 0, art.width, art.height);

        if (theme === "pink")
          {save(`${layout.number}-${layout.id}-pink-transparent`, preview);}

        ctx.globalCompositeOperation = "destination-over";
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, art.width, art.height);
        ctx.globalCompositeOperation = "source-over";
        previews.set(`${layout.id}/${theme}`, { canvas: preview, crop });
        save(`${layout.number}-${layout.id}-${theme}`, preview);
      }

      // Compositing remains correct when the head turns or its eyes close.
      const turnedLayers = renderer.render(-35, 20, { blink: 1, gazeX: 3 });
      const turned = checkLayers(art, turnedLayers);
      validation.push({ id: `${layout.id}/turned`, ...turned });
    }

    for (const [theme, bg, ink] of [
      ["paper", "#f9f3e5", "#161616"],
      ["pink", "#FF4ECF", "#A60079"],
    ]) {
      const sheet = document.createElement("canvas");
      sheet.width = 2100;
      sheet.height = 1590;
      const ctx = sheet.getContext("2d");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      ctx.fillStyle = ink;
      ctx.font = "600 30px Arial";
      ctx.fillText("AGENT FIRST / TIGHTER COMPOSITIONS", 42, 50);
      ctx.font = "20px Arial";
      ctx.fillText(
        "Same drawn letters. Shared dry-ink texture. Head always in front.",
        42,
        85,
      );
      layouts.forEach((layout, index) => {
        const slot = {
          x: 32 + (index % 3) * 695,
          y: 125 + Math.floor(index / 3) * 725,
          width: 665,
          height: 690,
        };

        const { canvas, crop } = previews.get(`${layout.id}/${theme}`);
        ctx.fillStyle = ink;
        ctx.font = "600 23px Arial";
        ctx.fillText(
          `${layout.number} / ${layout.name.toUpperCase()}`,
          slot.x + 12,
          slot.y + 25,
        );

        // Equal canvas scale keeps the head/type size differences honest.
        const factor = Math.min(
          slot.width / canvas.width,
          (slot.height - 46) / canvas.height,
        );

        const w = canvas.width * factor,
          h = canvas.height * factor;

        ctx.drawImage(canvas, slot.x + (slot.width - w) / 2, slot.y + 46, w, h);
      });
      save(`comparison-${theme}`, sheet);
    }

    // A final grain pass must survive all the overlapping lettering shadow fills.
    const layout = POSTER_LAYOUTS[0];

    const plain = document.createElement("canvas"),
      textured = document.createElement("canvas");

    const plainText = createAgentComposition(plain, layout, {
      scale: 1,
      grain: 0,
    }).render().text;

    const dryText = createAgentComposition(textured, layout, {
      scale: 1,
    }).render().text;

    const pixels = (c) =>
      c.getContext("2d").getImageData(0, 0, c.width, c.height).data;

    const solid = pixels(plainText),
      dry = pixels(dryText);

    let inkPixels = 0,
      grainPixels = 0;

    for (let i = 3; i < solid.length; i += 4)
      {if (solid[i] === 255) {
        inkPixels++;

        if (dry[i] > 0 && dry[i] < 80) {grainPixels++;}
      }}

    return {
      images,
      validation,
      texture: { inkPixels, grainPixels, fraction: grainPixels / inkPixels },
    };
  });

  for (const [name, data] of Object.entries(result.images))
    {await writeFile(`${output}/${name}.png`, Buffer.from(data, "base64"));}

  for (const check of result.validation) {
    assert.equal(
      check.mismatch,
      0,
      `${check.id}: lettering must not show through the head`,
    );
    assert.equal(check.wrongInk, 0, check.id);
    assert.ok(
      check.overlap > 100,
      `${check.id}: layout should actually overlap`,
    );

    if (check.edgeMargins)
      {assert.ok(
        check.edgeMargins.every((margin) => margin > 8),
        `${check.id}: clipped art`,
      );}
  }

  assert.deepEqual(errors, []);
  assert.ok(
    result.texture.grainPixels > 1000,
    "Texture must survive the lettering fills",
  );
  await writeFile(
    `${output}/verification.json`,
    JSON.stringify(
      { layouts: result.validation, texture: result.texture, errors },
      null,
      2,
    ),
  );
  console.log(
    "Five new poster variations and the previous spacing rendered. Shared dry texture, single ink, clear margins, and foreground occlusion verified at rest and while turned.",
  );
} finally {
  await browser.close();
}
