import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const output = "outputs/agent-eyes";

await mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });

  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/agent-head.html");
  await page.waitForFunction(() => Boolean(window.agentHead));

  const result = await page.evaluate(async () => {
    const { createHeadRenderer } = await import("/src/engine/head-renderer.js");
    const { EYE_STYLES } = await import("/src/art/agent-eyes.js");

    const originalStyles = EYE_STYLES.filter(
      (style) => Number(style.number) <= 8,
    );

    const target = document.createElement("canvas");

    const renderer = createHeadRenderer(target, {
      resolution: 960,
      ink: "#161616",
    });

    const images = {},
      poses = {};

    const bounds = (canvas) => {
      const { width, height } = canvas;

      const data = canvas
        .getContext("2d")
        .getImageData(0, 0, width, height).data;

      let left = width,
        top = height,
        right = 0,
        bottom = 0;

      for (let y = 0; y < height; y++)
        {for (let x = 0; x < width; x++)
          {if (data[(y * width + x) * 4 + 3] > 20) {
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }}}

      return {
        left: left - 16,
        top: top - 16,
        width: right - left + 33,
        height: bottom - top + 33,
      };
    };

    for (const style of originalStyles) {
      renderer.setEyes(style.id);
      renderer.render(24, -12);
      images[`${style.number}-${style.id}-transparent`] = target
        .toDataURL()
        .split(",")[1];
      const context = target.getContext("2d");
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#f9f3e5";
      context.fillRect(0, 0, target.width, target.height);
      context.globalCompositeOperation = "source-over";
      images[`${style.number}-${style.id}-paper`] = target
        .toDataURL()
        .split(",")[1];
      renderer.render(0, 0);
      poses[style.id] = target.toDataURL();
    }

    renderer.render(24, -12);
    const crop = bounds(target);

    for (const theme of ["paper", "pink"]) {
      const sheet = document.createElement("canvas");
      sheet.width = 2000;
      sheet.height = 1080;
      const ctx = sheet.getContext("2d");
      const background = theme === "pink" ? "#FF4ECF" : "#f9f3e5";
      const ink = theme === "pink" ? "#A60079" : "#161616";
      renderer.setInk(ink);
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      ctx.fillStyle = ink;
      ctx.font = "600 32px Arial";
      ctx.fillText("EIGHT WAYS TO LOOK AT YOU", 34, 49);
      ctx.font = "19px Arial";
      ctx.fillText(
        "Same head, pose, and texture. Only the eyes change.",
        34,
        83,
      );

      for (const [i, style] of originalStyles.entries()) {
        const x = (i % 4) * 500 + 20,
          y = Math.floor(i / 4) * 475 + 115;

        ctx.fillStyle = ink;
        ctx.font = "600 22px Arial";
        ctx.fillText(
          `${style.number} / ${style.name.toUpperCase()}`,
          x + 12,
          y + 22,
        );
        renderer.setEyes(style.id);
        renderer.render(24, -12);
        const scale = Math.min(460 / crop.width, 350 / crop.height);

        const w = crop.width * scale,
          h = crop.height * scale;

        ctx.drawImage(
          target,
          crop.left,
          crop.top,
          crop.width,
          crop.height,
          x + (460 - w) / 2,
          y + 53 + (350 - h) / 2,
          w,
          h,
        );
        ctx.font = "16px Arial";
        ctx.fillText(style.note, x + 12, y + 430);
      }

      images[`comparison-${theme}`] = sheet.toDataURL().split(",")[1];
    }

    const closeups = document.createElement("canvas");
    closeups.width = 1600;
    closeups.height = 950;
    const ctx = closeups.getContext("2d");
    ctx.fillStyle = "#f9f3e5";
    ctx.fillRect(0, 0, 1600, 950);
    ctx.fillStyle = "#161616";
    ctx.font = "600 28px Arial";
    ctx.fillText("EYES / STRAIGHT ON", 28, 45);

    for (const [i, style] of originalStyles.entries()) {
      const x = (i % 4) * 400 + 20,
        y = Math.floor(i / 4) * 430 + 80;

      ctx.fillStyle = "#161616";
      ctx.font = "600 20px Arial";
      ctx.fillText(`${style.number} / ${style.name}`, x, y + 20);
      const img = new Image();
      img.src = poses[style.id];
      await img.decode();
      ctx.drawImage(img, 270, 310, 430, 420, x, y + 44, 360, 352);
    }

    images["eyes-closeup"] = closeups.toDataURL().split(",")[1];

    return { images, styles: EYE_STYLES };
  });

  for (const [name, data] of Object.entries(result.images))
    {await writeFile(`${output}/${name}.png`, Buffer.from(data, "base64"));}

  assert.equal(
    await page.locator("#eyes option").count(),
    result.styles.length,
  );
  const hashes = [];

  for (const style of result.styles) {
    await page.locator("#eyes").selectOption(style.id);
    assert.equal(
      await page.evaluate(() => window.agentHead.getState().eyes),
      style.id,
    );
    hashes.push(
      await page.locator("#head").evaluate((canvas) => canvas.toDataURL()),
    );
  }

  assert.equal(new Set(hashes).size, result.styles.length);
  await page.locator("#eyes").selectOption("beans");
  await page.locator("#angles").click();
  await page.screenshot({
    path: `${output}/live-angle-picker.png`,
    fullPage: true,
  });
  await page.locator("#angles").click();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#save").click(),
  ]);

  assert.equal(download.suggestedFilename(), "agent-head-beans-original.png");
  await download.saveAs(`${output}/exported-beans.png`);

  for (const width of [900, 650, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `overflow at ${width}`,
    );
    await page.screenshot({
      path: `${output}/page-${width}.png`,
      fullPage: true,
    });
  }

  assert.deepEqual(errors, []);
  await writeFile(
    `${output}/verification.json`,
    JSON.stringify(
      {
        styles: result.styles,
        selector: true,
        differentRenders: result.styles.length,
        exportStyle: true,
        widths: [1440, 900, 650, 390, 320],
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    "Original eight eye styles rendered; all eye choices, export, and desktop/mobile layouts passed.",
  );
} finally {
  await browser.close();
}
