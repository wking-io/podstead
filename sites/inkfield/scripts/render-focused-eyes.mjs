import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const output = "outputs/agent-focused";

await mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });

  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/agent-head.html?eyes=focused");
  await page.waitForFunction(() => Boolean(window.agentHead));
  assert.equal(await page.locator("#eyes").inputValue(), "focused");
  assert.equal(
    await page.evaluate(() => window.agentHead.getState().eyes),
    "focused",
  );

  const result = await page.evaluate(async () => {
    const { createHeadRenderer } = await import("/src/engine/head-renderer.js");
    const { FOCUSED_STYLES } = await import("/src/art/agent-eyes.js");
    const variants = FOCUSED_STYLES.filter((style) => style.id !== "focused");
    const target = document.createElement("canvas");

    const renderer = createHeadRenderer(target, {
      resolution: 960,
      ink: "#161616",
    });

    const images = {};

    const save = (name, canvas = target) =>
      (images[name] = canvas.toDataURL().split(",")[1]);

    for (const style of FOCUSED_STYLES) {
      renderer.setEyes(style.id);
      renderer.render(24, -12);
      save(`${style.number}-${style.id}-transparent`);
      const ctx = target.getContext("2d");
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#f9f3e5";
      ctx.fillRect(0, 0, 960, 960);
      ctx.globalCompositeOperation = "source-over";
      save(`${style.number}-${style.id}-paper`);
    }

    for (const [theme, background, ink] of [
      ["paper", "#f9f3e5", "#161616"],
      ["pink", "#FF4ECF", "#A60079"],
    ]) {
      renderer.setInk(ink);
      const sheet = document.createElement("canvas");
      sheet.width = 1800;
      sheet.height = 1420;
      const ctx = sheet.getContext("2d");
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      ctx.fillStyle = ink;
      ctx.font = "600 36px Arial";
      ctx.fillText("FOCUSED / SIX MORE EXPRESSIONS", 44, 57);
      ctx.font = "22px Arial";
      ctx.fillText(
        "Same head. Same dry ink. Six variations on the focused stare.",
        44,
        96,
      );

      for (const [i, style] of variants.entries()) {
        const x = (i % 3) * 600 + 30,
          y = Math.floor(i / 3) * 630 + 145;

        ctx.fillStyle = ink;
        ctx.font = "600 25px Arial";
        ctx.fillText(
          `${style.number} / ${style.name.toUpperCase()}`,
          x + 12,
          y + 25,
        );
        renderer.setEyes(style.id);
        renderer.render(24, -12);
        ctx.drawImage(target, 20, 205, 810, 560, x, y + 62, 540, 373.33);
        // A front-facing eye inset makes the small differences easy to compare.
        renderer.render(0, 0);
        ctx.drawImage(target, 315, 440, 330, 170, x + 155, y + 457, 231, 119);
        ctx.font = "19px Arial";
        ctx.fillText(style.note, x + 12, y + 607);
      }

      save(`comparison-${theme}`, sheet);
    }

    renderer.setInk("#161616");
    const closeups = document.createElement("canvas");
    closeups.width = 1500;
    closeups.height = 1290;
    const ctx = closeups.getContext("2d");
    ctx.fillStyle = "#f9f3e5";
    ctx.fillRect(0, 0, closeups.width, closeups.height);
    ctx.fillStyle = "#161616";
    ctx.font = "600 30px Arial";
    ctx.fillText("THE FOCUSED FAMILY", 32, 52);
    ctx.font = "21px Arial";
    ctx.fillText("Original 08 →", 830, 51);
    renderer.setEyes("focused");
    renderer.render(0, 0);
    ctx.drawImage(target, 315, 440, 330, 170, 1060, 17, 330, 170);
    ctx.font = "21px Arial";
    ctx.fillText("All six studies, viewed straight on.", 32, 89);

    for (const [i, style] of variants.entries()) {
      const x = (i % 3) * 500 + 25,
        y = Math.floor(i / 3) * 530 + 200;

      ctx.fillStyle = "#161616";
      ctx.font = "600 24px Arial";
      ctx.fillText(`${style.number} / ${style.name}`, x, y + 25);
      renderer.setEyes(style.id);
      renderer.render(0, 0);
      ctx.drawImage(target, 270, 310, 430, 420, x, y + 55, 450, 439.53);
    }

    save("eyes-closeup", closeups);

    // The expressions must remain legible and attached across the head turn.
    const angles = document.createElement("canvas");
    angles.width = 1800;
    angles.height = 1660;
    const actx = angles.getContext("2d");
    actx.fillStyle = "#f9f3e5";
    actx.fillRect(0, 0, angles.width, angles.height);

    for (const [row, style] of variants.entries()) {
      renderer.setEyes(style.id);
      actx.fillStyle = "#161616";
      actx.font = "600 19px Arial";
      actx.fillText(`${style.number} / ${style.name}`, 20, row * 270 + 30);

      for (const [col, [yaw, pitch]] of [
        [-48, 0],
        [0, 34],
        [0, 0],
        [0, -34],
        [48, 0],
      ].entries()) {
        renderer.render(yaw, pitch);
        actx.drawImage(target, 280 + col * 300, row * 270, 270, 270);
      }
    }

    save("turn-check", angles);

    return { images, styles: FOCUSED_STYLES };
  });

  for (const [name, data] of Object.entries(result.images)) {
    await writeFile(`${output}/${name}.png`, Buffer.from(data, "base64"));
  }

  const renders = [];

  for (const style of result.styles) {
    await page.locator("#eyes").selectOption(style.id);
    assert.equal(
      await page.evaluate(() => window.agentHead.getState().eyes),
      style.id,
    );
    renders.push(
      await page.locator("#head").evaluate((canvas) => canvas.toDataURL()),
    );
  }

  assert.equal(new Set(renders).size, result.styles.length);
  await page.locator("#eyes").selectOption("focused-narrow");
  await page.locator("#angles").click();

  const poseRenders = await page
    .locator(".pose canvas")
    .evaluateAll((canvases) => canvases.map((c) => c.toDataURL()));

  assert.equal(new Set(poseRenders).size, 9);
  await page.screenshot({ path: `${output}/live-preview.png`, fullPage: true });
  await page.locator("#angles").click();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#save").click(),
  ]);

  assert.equal(
    download.suggestedFilename(),
    "agent-head-focused-narrow-original.png",
  );
  await download.saveAs(`${output}/exported-focused-narrow.png`);

  for (const width of [900, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `overflow at ${width}`,
    );
  }

  assert.deepEqual(errors, []);
  await writeFile(
    `${output}/verification.json`,
    JSON.stringify(
      {
        styles: result.styles,
        focusedQuery: true,
        distinctExpressions: renders.length,
        poseCount: 9,
        exportStyle: true,
        widths: [1440, 900, 390, 320],
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    "Six focused variations rendered. Focused selection, nine poses, export, and responsive layout passed.",
  );
} finally {
  await browser.close();
}
