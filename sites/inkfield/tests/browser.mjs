import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const output = resolve("outputs/inkfield");

await mkdir(output, { recursive: true });

const port = 4174;

const server = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, PORT: String(port) },
  stdio: ["ignore", "pipe", "pipe"],
});

await new Promise((done, reject) => {
  const timer = setTimeout(
    () => reject(new Error("Test server did not start")),
    5000,
  );

  server.once("error", reject);
  server.once("exit", (code) => {
    if (code) {reject(new Error(`Test server exited ${code}`));}
  });
  server.stdout.once("data", () => {
    clearTimeout(timer);
    done();
  });
});

let browser;

try {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_BROWSER
      ? { executablePath: process.env.PLAYWRIGHT_BROWSER }
      : { channel: "chrome" }),
  });

  const page = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
    deviceScaleFactor: 1,
  });

  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${port}`);
  await page.waitForFunction(() => window.inkfield?.getStats()?.marks > 0);

  const settle = () =>
    page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        ),
    );

  const digest = () =>
    page.evaluate(async () => {
      const c = document.querySelector("#artwork");

      const bytes = c
        .getContext("2d")
        .getImageData(0, 0, c.width, c.height).data;

      const result = await crypto.subtle.digest("SHA-256", bytes);

      return Array.from(new Uint8Array(result), (v) =>
        v.toString(16).padStart(2, "0"),
      ).join("");
    });

  const initial = await digest();
  await page.screenshot({
    path: resolve(output, "workbench.png"),
    fullPage: true,
  });

  const metrics = await page.evaluate(async () => {
    const { render, DEFAULTS } = await import("/src/engine/index.js");

    const scene = {
      width: 140,
      height: 140,
      marks: [
        {
          kind: "stroke",
          id: "line",
          points: [
            [15, 45],
            [125, 95],
          ],
          width: 16,
        },
      ],
    };

    const sample = (settings, marks = scene.marks) => {
      const c = document.createElement("canvas");
      render(
        c,
        { ...scene, marks },
        { ...DEFAULTS, paper: "transparent", scale: 2, ...settings },
      );
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let mass = 0;

      for (let i = 3; i < d.length; i += 4) {mass += d[i];}

      return { data: d, mass };
    };

    const a = sample({}),
      b = sample({}),
      other = sample({ seed: "other" });

    const same = (x, y) => x.every((v, i) => v === y[i]);

    const light = sample({ pressure: 0.4 }).mass,
      heavy = sample({ pressure: 1.5 }).mass;

    const smooth = sample({ grain: 0 }).mass,
      dry = sample({ grain: 1.3 }).mass;

    const twice = sample({}, [
      ...scene.marks,
      { ...scene.marks[0], id: "second" },
    ]).mass;

    const hashes = Object.keys(
      (await import("/src/engine/index.js")).BRUSHES,
    ).map((tool) => sample({ tool }).mass);

    const mask = document.createElement("canvas");
    render(
      mask,
      {
        width: 100,
        height: 100,
        marks: [
          {
            kind: "fill",
            id: "solid",
            points: [
              [10, 10],
              [90, 10],
              [90, 90],
              [10, 90],
            ],
          },
          {
            kind: "fill",
            id: "hole",
            color: "paper",
            points: [
              [30, 30],
              [70, 30],
              [70, 70],
              [30, 70],
            ],
          },
        ],
      },
      { paper: "transparent", scale: 1, grain: 0, wobble: 0 },
    );
    const m = mask.getContext("2d");

    return {
      deterministic: same(a.data, b.data),
      differentSeed: !same(a.data, other.data),
      light,
      heavy,
      smooth,
      dry,
      overdraw: twice,
      once: a.mass,
      uniqueTools: new Set(hashes).size,
      outerAlpha: m.getImageData(0, 0, 1, 1).data[3],
      holeAlpha: m.getImageData(50, 50, 1, 1).data[3],
      solidAlpha: m.getImageData(20, 20, 1, 1).data[3],
    };
  });

  assert.ok(metrics.deterministic && metrics.differentSeed);
  assert.ok(metrics.heavy > metrics.light * 1.5);
  assert.ok(metrics.smooth > metrics.dry);
  assert.ok(metrics.overdraw > metrics.once);
  assert.equal(metrics.uniqueTools, 4);
  assert.equal(metrics.outerAlpha, 0);
  assert.equal(metrics.holeAlpha, 0);
  assert.equal(metrics.solidAlpha, 255);
  console.log(
    "Raster: determinism, seed sensitivity, pressure, tooth, overlap, 4 tools, transparent knockouts passed.",
  );

  for (const [scene, label] of [
    ["flash", "Flash sheet"],
    ["lettering", "Lettering"],
    ["marks", "Tool study"],
    ["creature", "Creature"],
  ]) {
    await page.getByRole("tab", { name: label, exact: true }).click();
    await settle();

    const image = await page
      .locator("#artwork")
      .evaluate(async (canvas, scene) => {
        const { render } = await import("/src/engine/index.js");

        const c = document.createElement("canvas"),
          r = window.inkfield.getState();

        render(c, window.inkfield.getScene(), { ...r.settings, scale: 2 });

        return c.toDataURL("image/png").split(",")[1];
      }, scene);

    await writeFile(
      resolve(output, `${scene}.png`),
      Buffer.from(image, "base64"),
    );
    assert.ok(
      await page.evaluate(() => window.inkfield.getStats().marks > 100),
    );
  }

  await page.getByRole("tab", { name: "Flash sheet", exact: true }).click();
  await settle();
  assert.equal(await digest(), initial);

  // Save, change, and load a real downloaded recipe through the file input.
  const download = page.waitForEvent("download");
  await page.locator("#save-preset").click();
  const recipe = await download;
  const recipePath = resolve(output, "field-028.json");
  await recipe.saveAs(recipePath);
  await page.getByRole("button", { name: "Wax pencil", exact: true }).click();
  await settle();
  assert.notEqual(await digest(), initial);
  await page.locator("#preset-file").setInputFiles(recipePath);
  await settle();
  assert.equal(await digest(), initial);
  await page
    .locator("#preset-file")
    .setInputFiles({
      name: "invalid.json",
      mimeType: "application/json",
      buffer: Buffer.from('{"format":"bad"}'),
    });
  await settle();
  assert.equal(await digest(), initial);
  assert.match(await page.locator("#toast").textContent(), /not a compatible/);
  console.log(
    "Recipes: downloaded, restored identical pixels, rejected invalid import without changing art.",
  );

  await page.getByRole("tab", { name: "Lettering", exact: true }).click();
  await settle();
  const oldText = await digest();
  await page
    .getByRole("textbox", { name: "Lettering text" })
    .fill("HELLO\nHUMAN!");
  await settle();
  assert.notEqual(await digest(), oldText);
  await page.locator("#seed").fill("EDITION-TEST");
  await page.locator("#seed").press("Tab");
  await settle();
  assert.equal(
    (await page.evaluate(() => window.inkfield.getState())).settings.seed,
    "EDITION-TEST",
  );

  await page.getByRole("tab", { name: "Draw freely", exact: true }).click();
  await settle();
  const box = await page.locator("#artwork").boundingBox();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.35, {
    steps: 30,
  });
  await page.mouse.up();
  await settle();
  assert.equal(
    (await page.evaluate(() => window.inkfield.getState())).freehand.length,
    1,
  );
  await page.getByRole("button", { name: "Undo", exact: false }).click();
  await settle();
  assert.equal(
    (await page.evaluate(() => window.inkfield.getState())).freehand.length,
    0,
  );
  // Pen pressure from PointerEvents exercises the same input pipeline.
  await page.locator("#artwork").evaluate((canvas) => {
    const r = canvas.getBoundingClientRect();

    for (const [type, x, pressure] of [
      ["pointerdown", 0.2, 0.2],
      ["pointermove", 0.35, 0.4],
      ["pointermove", 0.55, 0.8],
      ["pointerup", 0.6, 0.8],
    ])
      {canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          pointerType: "pen",
          button: 0,
          bubbles: true,
          clientX: r.left + r.width * x,
          clientY: r.top + r.height * 0.3,
          pressure,
        }),
      );}
  });
  await settle();
  const drawn = await page.evaluate(() => window.inkfield.getState().freehand);
  assert.equal(drawn.length, 1);
  assert.notEqual(drawn[0].points[0][2], drawn[0].points.at(-1)[2]);
  await page.locator("#clear").click();
  await settle();
  assert.equal(
    (await page.evaluate(() => window.inkfield.getState())).freehand.length,
    0,
  );
  console.log(
    "Interaction: lettering, seed input, mouse draw, undo, pen pressure, clear passed.",
  );

  await page.locator("#preset-file").setInputFiles(recipePath);
  await settle();
  await page
    .getByRole("checkbox", { name: "Transparent", exact: true })
    .check();
  const pngDownload = page.waitForEvent("download");
  await page.locator("#export-png").click();
  const png = await pngDownload;
  const pngPath = resolve(output, "flash-transparent.png");
  await png.saveAs(pngPath);
  const bytes = await readFile(pngPath);
  assert.equal(bytes.readUInt32BE(16), 1800);
  assert.equal(bytes.readUInt32BE(20), 1960);

  const pngAlpha = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0);

    return ctx.getImageData(0, 0, 1, 1).data[3];
  }, bytes.toString("base64"));

  assert.equal(pngAlpha, 0);
  await page
    .getByRole("checkbox", { name: "Transparent", exact: true })
    .uncheck();
  await page
    .getByRole("button", { name: "Inspect texture", exact: false })
    .click();
  assert.equal(
    await page.locator("#zoom-dialog").evaluate((el) => el.open),
    true,
  );
  await page.getByRole("button", { name: "Close texture inspection" }).click();
  await page.locator("#toggle-reference").click();
  assert.equal(await page.locator("#reference-tray img").count(), 4);
  await page.locator("#close-reference").click();
  console.log(
    "Output: 1800 × 1960 transparent PNG, native-pixel inspection, 4 references passed.",
  );

  await page.reload();
  await page.waitForFunction(() => window.inkfield?.getStats()?.marks > 0);
  assert.equal(await digest(), initial);

  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await settle();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `No horizontal overflow at ${width}px`,
    );

    if (width === 390)
      {await page.screenshot({
        path: resolve(output, "mobile.png"),
        fullPage: true,
      });}
  }

  assert.deepEqual(errors, []);
  console.log(
    "Layout: 1440, 768, 390, 320 px; session restoration; no page errors.",
  );
  await writeFile(
    resolve(output, "verification.json"),
    JSON.stringify(
      { date: new Date().toISOString(), metrics, errors, checks: "all passed" },
      null,
      2,
    ),
  );
} finally {
  if (browser) {await browser.close();}

  server.kill();
}
