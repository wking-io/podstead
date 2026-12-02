import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const output = "outputs/agent-head";

await mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });

  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/agent-head.html");
  await page.waitForFunction(() => Boolean(window.agentHead));
  // Keep this suite's texture comparisons and pointer checks independent of idle gestures.
  await page.locator("#eye-motion").click();

  const renders = await page.evaluate(async () => {
    const { createHeadRenderer } = await import("/src/engine/head-renderer.js");
    const { headScene } = await import("/src/art/agent-head.js");
    const canvas = document.createElement("canvas");

    const renderer = createHeadRenderer(canvas, {
      resolution: 600,
      ink: "#161616",
    });

    const sheet = document.createElement("canvas");
    sheet.width = 1800;
    sheet.height = 1980;
    const ctx = sheet.getContext("2d");
    ctx.fillStyle = "#f9f3e5";
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.fillStyle = "#171915";
    ctx.font = "600 34px Arial";
    ctx.fillText("AGENT FIRST / HEAD TURN", 45, 55);
    ctx.font = "20px Arial";
    ctx.fillText("One head · nine viewpoints · single ink", 45, 90);

    const names = [
      "UP LEFT",
      "UP",
      "UP RIGHT",
      "LEFT",
      "FRONT",
      "RIGHT",
      "DOWN LEFT",
      "DOWN",
      "DOWN RIGHT",
    ];

    const validation = [];
    let i = 0;

    for (const pitch of [34, 0, -34]) {
      for (const yaw of [-48, 0, 48]) {
        renderer.render(yaw, pitch);

        const x = (i % 3) * 600,
          y = Math.floor(i / 3) * 610 + 130;

        ctx.font = "600 20px Arial";
        ctx.fillText(names[i], x + 24, y);
        ctx.drawImage(canvas, x, y + 15);

        const pixels = canvas
          .getContext("2d")
          .getImageData(0, 0, 600, 600).data;

        validation.push({
          name: names[i],
          yaw,
          pitch,
          cornerAlpha: pixels[3],
          surfaces: headScene(yaw, pitch).surfaces,
        });
        i++;
      }
    }

    const times = [];

    for (let i = 0; i < 90; i++) {
      const start = performance.now();
      renderer.render(Math.sin(i / 20) * 55, Math.cos(i / 17) * 38);
      times.push(performance.now() - start);
    }

    times.sort((a, b) => a - b);
    renderer.render(24, -12);

    return {
      sheet: sheet.toDataURL().split(",")[1],
      transparent: canvas.toDataURL().split(",")[1],
      validation,
      performance: { medianMs: times[45], p95Ms: times[85] },
    };
  });

  await writeFile(
    `${output}/pose-sheet.png`,
    Buffer.from(renders.sheet, "base64"),
  );
  await writeFile(
    `${output}/head-transparent.png`,
    Buffer.from(renders.transparent, "base64"),
  );

  for (const pose of renders.validation) {assert.equal(pose.cornerAlpha, 0);}

  await page.screenshot({ path: `${output}/desktop-pink.png` });
  await page.locator("#theme").selectOption("paper");
  await page.screenshot({ path: `${output}/desktop-paper.png` });
  const bounds = await page.locator("#stage").boundingBox();
  await page.mouse.move(15, bounds.y + bounds.height / 2);
  await page.waitForFunction(() => window.agentHead.getState().yaw < -40);
  await page.screenshot({ path: `${output}/look-left.png` });
  await page.mouse.move(1420, bounds.y + bounds.height / 2);
  await page.waitForFunction(() => window.agentHead.getState().yaw > 40);
  await page.screenshot({ path: `${output}/look-right.png` });
  await page.mouse.move(bounds.x + bounds.width / 2, 8);
  await page.waitForFunction(() => window.agentHead.getState().pitch > 25);
  await page.mouse.move(bounds.x + bounds.width / 2, 980);
  await page.waitForFunction(() => window.agentHead.getState().pitch < -25);
  await page.locator("#center").click();
  await page.waitForFunction(() => !window.agentHead.getState().running);
  const held = await page.evaluate(() => window.agentHead.getState());
  assert.equal(held.yaw, 0);
  assert.equal(held.pitch, 0);
  await page.mouse.move(100, 200);
  assert.equal(
    await page.evaluate(() => window.agentHead.getState().target.yaw),
    0,
  );
  await page.locator("#stage").focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => window.agentHead.getState().yaw === 8);
  await page.keyboard.press("Home");
  await page.waitForFunction(() => window.agentHead.getState().yaw === 0);

  const before = await page
    .locator("#head")
    .evaluate((canvas) => canvas.toDataURL());

  await page.locator("#grain").fill("0");
  assert.notEqual(
    await page.locator("#head").evaluate((canvas) => canvas.toDataURL()),
    before,
  );
  await page.locator("#grain").fill("1.15");
  assert.equal(
    await page.locator("#head").evaluate((canvas) => canvas.toDataURL()),
    before,
  );
  await page.locator("#angles").click();
  assert.equal(await page.locator(".pose").count(), 9);
  await page.locator('[data-pose="2"]').click();
  await page.waitForFunction(() => !window.agentHead.getState().running);
  assert.equal(await page.evaluate(() => window.agentHead.getState().yaw), 48);
  await page.screenshot({ path: `${output}/angle-picker.png`, fullPage: true });
  await page.locator("#angles").click();

  const themeIds = await page
    .locator("#theme option")
    .evaluateAll((options) => options.map((option) => option.value));

  for (const id of themeIds) {
    await page.locator("#theme").selectOption(id);

    const colors = await page.evaluate(() => {
      const canvas = document.querySelector("#head");

      const data = canvas
        .getContext("2d")
        .getImageData(0, 0, canvas.width, canvas.height).data;

      const ink = getComputedStyle(document.body)
        .getPropertyValue("--ink")
        .trim();

      const expected = [1, 3, 5].map((offset) =>
        Number.parseInt(ink.slice(offset, offset + 2), 16),
      );

      let wrong = 0,
        opaque = 0;

      for (let i = 0; i < data.length; i += 4)
        {if (data[i + 3] === 255) {
          opaque++;

          if (
            expected.some(
              (value, channel) => Math.abs(data[i + channel] - value) > 1,
            )
          )
            {wrong++;}
        }}

      return {
        wrong,
        opaque,
        background: getComputedStyle(document.body).backgroundColor,
      };
    });

    assert.equal(colors.wrong, 0, id);
    assert.ok(colors.opaque > 1000, id);
  }

  await page.locator("#theme").selectOption("paper");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#save").click(),
  ]);

  await download.saveAs(`${output}/exported-head.png`);

  const exported = await page.evaluate(async () => {
    const image = new Image();
    image.src = "/outputs/agent-head/exported-head.png";
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);

    return {
      width: canvas.width,
      height: canvas.height,
      cornerAlpha: ctx.getImageData(0, 0, 1, 1).data[3],
    };
  });

  assert.deepEqual(exported, { width: 1920, height: 1920, cornerAlpha: 0 });

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.screenshot({
      path: `${output}/mobile-${width}.png`,
      fullPage: true,
    });
  }

  const reduced = await browser.newPage({ reducedMotion: "reduce" });
  await reduced.goto("http://127.0.0.1:4173/agent-head.html");
  await reduced.waitForFunction(() => Boolean(window.agentHead));
  assert.equal(
    await reduced.evaluate(() => window.agentHead.getState().following),
    false,
  );
  await reduced.mouse.move(5, 5);
  assert.equal(
    await reduced.evaluate(() => window.agentHead.getState().target.yaw),
    24,
  );
  await reduced.close();

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  mobile.on("pageerror", (error) => errors.push(error.message));
  await mobile.goto("http://127.0.0.1:4173/agent-head.html");
  await mobile.waitForFunction(() => Boolean(window.agentHead));
  const touchBounds = await mobile.locator("#stage").boundingBox();
  const session = await mobile.context().newCDPSession(mobile);
  const touchY = touchBounds.y + touchBounds.height / 2;
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: touchBounds.x + 15, y: touchY }],
  });
  await mobile.waitForFunction(
    () => window.agentHead.getState().target.yaw < -20,
  );
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: touchBounds.x + touchBounds.width - 15, y: touchY }],
  });
  await mobile.waitForFunction(() => window.agentHead.getState().yaw > 20);
  await mobile.screenshot({ path: `${output}/touch-drag.png`, fullPage: true });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await mobile.waitForFunction(
    () => window.agentHead.getState().target.yaw === 24,
  );
  await mobile.close();
  assert.deepEqual(errors, []);
  await writeFile(
    `${output}/verification.json`,
    JSON.stringify(
      {
        poses: renders.validation,
        performance: renders.performance,
        pointerAxes: true,
        pause: true,
        keyboard: true,
        deterministicTexture: true,
        reducedMotion: true,
        touchDrag: true,
        themeIds,
        exported,
        widths: [1440, 390, 320],
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({ performance: renders.performance, errors, passed: true }),
  );
} finally {
  await browser.close();
}
