import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const output = "outputs/agent-joined-motion";

await mkdir(`${output}/frames`, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const errors = [];

  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });

  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.install();
  await page.goto("http://127.0.0.1:4173/agent-head.html");
  await page.waitForFunction(() => Boolean(window.agentHead));
  await page.clock.runFor(32);
  assert.equal(await page.locator("#eyes").inputValue(), "joined");
  await page.evaluate(() => {
    window.agentHead.hold(24, -12);
    window.eyeSamples = [];
    window.eyeObserver = setInterval(
      () => window.eyeSamples.push(window.agentHead.getState()),
      20,
    );
  });
  await page.clock.runFor(12_000);

  const samples = await page.evaluate(() => {
    clearInterval(window.eyeObserver);

    return window.eyeSamples;
  });

  assert.ok(
    samples.some((s) => s.eyePose.blink > 0.93),
    "autonomous full blink",
  );
  assert.ok(
    samples.some(
      (s) => Math.abs(s.eyePose.gazeX) + Math.abs(s.eyePose.gazeY) > 2,
    ),
    "autonomous glance",
  );
  assert.ok(
    samples.every((s) => s.yaw === 24 && s.pitch === -12),
    "eyes move independently of a held head",
  );
  assert.ok(
    samples.filter((s) => !s.running && s.eyeTimerPending).length > 450,
    "no continuous idle redraw",
  );

  await page.locator("#eye-motion").click();
  await page.clock.runFor(32);

  const paused = await page
    .locator("#head")
    .evaluate((canvas) => canvas.toDataURL());

  await page.clock.runFor(8000);
  assert.equal(
    await page.locator("#head").evaluate((canvas) => canvas.toDataURL()),
    paused,
  );
  assert.equal(
    await page.evaluate(() => window.agentHead.getState().eyeTimerPending),
    false,
  );
  await page.locator("#eye-motion").click();
  await page.clock.runFor(32);
  assert.equal(
    await page.evaluate(() => window.agentHead.getState().eyeTimerPending),
    true,
  );

  // Exercise the visibility handler without depending on headless browser tab visibility.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.runFor(10_000);
  assert.equal(
    await page.evaluate(() => window.agentHead.getState().running),
    false,
  );
  assert.equal(
    await page.evaluate(() => window.agentHead.getState().eyeTimerPending),
    false,
  );
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.runFor(32);
  assert.equal(
    await page.evaluate(() => window.agentHead.getState().eyePose.blink),
    0,
  );
  assert.ok(
    await page.evaluate(
      () => window.agentHead.getState().nextEyeAt > performance.now() + 2000,
    ),
  );

  await page.locator("#eyes").selectOption("focused");
  await page.clock.runFor(32);
  assert.equal(await page.locator("#eye-motion").isDisabled(), true);
  assert.equal(
    await page.evaluate(() => window.agentHead.getState().eyeTimerPending),
    false,
  );
  await page.locator("#eyes").selectOption("joined");
  await page.locator("#eye-motion").click();
  await page.clock.runFor(32);
  // Media-query changes use the browser rendering clock, so verify them on a real-clock page.
  const reduced = await browser.newPage();
  reduced.on("pageerror", (error) => errors.push(error.message));
  await reduced.goto("http://127.0.0.1:4173/agent-head.html");
  await reduced.waitForFunction(() => Boolean(window.agentHead));
  await reduced.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  assert.equal(
    await reduced.evaluate(() => window.agentHead.getState().reducedMotion),
    false,
  );
  await reduced.emulateMedia({ reducedMotion: "reduce" });
  await reduced.waitForTimeout(300);
  assert.equal(
    await reduced.evaluate(() => window.agentHead.getState().eyeMotion),
    false,
  );
  assert.equal(
    await reduced.evaluate(() => window.agentHead.getState().eyeTimerPending),
    false,
  );
  await reduced.reload();
  await reduced.waitForFunction(() => Boolean(window.agentHead));
  assert.equal(
    await reduced.evaluate(() => window.agentHead.getState().eyeMotion),
    false,
  );
  await reduced.close();

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: `${output}/live-preview.png`, fullPage: true });

  await page.exposeFunction("saveEyeFrame", async (index, data) => {
    await writeFile(
      `${output}/frames/${String(index).padStart(3, "0")}.png`,
      Buffer.from(data, "base64"),
    );
  });

  const artwork = await page.evaluate(async () => {
    const { createHeadRenderer } = await import("/src/engine/head-renderer.js");
    const { createEyeMotion } = await import("/src/engine/eye-motion.js");
    const target = document.createElement("canvas");

    const renderer = createHeadRenderer(target, {
      resolution: 640,
      eyes: "joined",
      ink: "#161616",
    });

    const motion = createEyeMotion();
    const preview = document.createElement("canvas");
    preview.width = preview.height = 640;
    const ctx = preview.getContext("2d");

    // Same eye performance and renderer as the live model, held at one angle for a clear review.
    for (let i = 0; i < 288; i++) {
      renderer.render(24, -12, motion.sample((i * 1000) / 24).pose);
      ctx.fillStyle = "#f9f3e5";
      ctx.fillRect(0, 0, 640, 640);
      ctx.drawImage(target, 0, 0);
      await window.saveEyeFrame(i, preview.toDataURL().split(",")[1]);
    }

    const poses = [
      ["Rest", {}],
      ["Small glance", { gazeX: -5, gazeY: -0.8 }],
      ["Closing", { blink: 0.65 }],
      ["Blink", { blink: 1 }],
    ];

    const sheet = document.createElement("canvas");
    sheet.width = 1600;
    sheet.height = 560;
    const s = sheet.getContext("2d");
    s.fillStyle = "#f9f3e5";
    s.fillRect(0, 0, 1600, 560);
    s.fillStyle = "#161616";
    s.font = "600 27px Arial";
    s.fillText("JOINED EYES / SMALLER, WITH A LITTLE LIFE", 28, 44);
    poses.forEach(([label, pose], i) => {
      renderer.render(24, -12, pose);
      s.drawImage(target, i * 400, 60, 400, 400);
      s.font = "19px Arial";
      s.fillText(label, i * 400 + 28, 506);
    });
    renderer.render(24, -12);

    return {
      sheet: sheet.toDataURL().split(",")[1],
      transparent: target.toDataURL().split(",")[1],
    };
  });

  await writeFile(
    `${output}/motion-studies.png`,
    Buffer.from(artwork.sheet, "base64"),
  );
  await writeFile(
    `${output}/head-transparent.png`,
    Buffer.from(artwork.transparent, "base64"),
  );
  assert.deepEqual(errors, []);
  await writeFile(
    `${output}/verification.json`,
    JSON.stringify(
      {
        defaultJoined: true,
        autonomousBlinks: true,
        autonomousGlances: true,
        independentOfHead: true,
        pause: true,
        idleSleep: true,
        visibilityHandler: true,
        reducedMotion: true,
        styleSwitch: true,
        widths: [1440, 390, 320],
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    "Smaller joined eyes: autonomous blinks and glances, pause, idle sleep, visibility handler, reduced motion, and layouts passed.",
  );
} finally {
  await browser.close();
}
