import { expect, test } from "@playwright/test";
import type { CDPSession } from "@playwright/test";

async function swipe(input: CDPSession, x: number, y: number, dx: number, dy: number) {
  await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });

  for (let step = 1; step <= 12; step++) {
    await input.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + dx * step / 12, y: y + dy * step / 12 }],
    });
  }

  await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test("pencil marks follow the theme and leave the cloud and footer links clickable", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Draw on page" })).toBeHidden();
  const marks = page.locator(".pencil-ink > g > path");
  await page.locator(".pencil-ink").waitFor({ state: "attached" });
  await page.mouse.move(40, 32);
  await page.mouse.down();
  await page.mouse.move(140, 54, { steps: 12 });
  await page.mouse.up();
  await expect(marks).toHaveCount(3);
  const geometry = await marks.evaluateAll((paths) => paths.map((path) => path.getAttribute("d")));
  expect(new Set(geometry).size).toBe(3);

  const ink = await marks.first().evaluate((path) => getComputedStyle(path).fill);
  await page.getByRole("button", { name: /Change the colour theme/ }).click();
  await expect(marks).toHaveCount(3);
  await expect(marks.first()).not.toHaveCSS("fill", ink);
  expect(await marks.evaluateAll((paths) => paths.map((path) => path.getAttribute("d")))).toEqual(geometry);

  await page.locator(".site-footer").click({ position: { x: 24, y: 8 } });
  await expect(marks).toHaveCount(6);
  const docs = page.getByRole("link", { name: "Docs", exact: true });
  await expect(docs).toHaveCSS("cursor", "pointer");
  await page.route("https://podstead.wking.dev/docs/", (route) => route.fulfill({ body: "Docs" }));
  await docs.click();
  await expect(page).toHaveURL("https://podstead.wking.dev/docs/");
});

test("a finished pencil stroke stays visible through every boil frame change", { tag: "@production" }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const ink = page.locator(".pencil-ink");
  await ink.waitFor({ state: "attached" });
  await page.mouse.move(40, 32);
  await page.mouse.down();
  await page.mouse.move(140, 54, { steps: 12 });
  await page.mouse.up();

  const samples = await ink.evaluate(async (layer) => {
    const frames = [...layer.querySelectorAll("g > path")];
    const animations = layer.getAnimations({ subtree: true });
    const duration = Number(animations[0].effect?.getComputedTiming().duration);

    for (const animation of animations) {
      animation.pause();
    }

    await Promise.all(animations.map((animation) => animation.ready));

    // Inspect both sides of each handoff, including the wrap back to the first frame.
    return [1, 2, 3].flatMap((step) =>
      [-0.0001, 0, 0.0001].map((offset) => {
        for (const animation of animations) {
          animation.currentTime = (duration * step) / 3 + offset;
        }

        return frames.flatMap((path, index) => getComputedStyle(path).visibility === "visible" ? [index] : []);
      }),
    );
  });

  expect(samples.map((visible) => visible.length)).toEqual(Array(samples.length).fill(1));
  expect(new Set(samples.flat())).toEqual(new Set([0, 1, 2]));

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(ink.locator("g > path:visible")).toHaveCount(1);
  await expect(ink.locator("g:first-child > path")).toBeVisible();
});

test("a sparsely sampled arc stays curved while drawing and in every finished pass", async ({ page }) => {
  await page.goto("/");
  const ink = page.locator(".pencil-ink");
  await ink.waitFor({ state: "attached" });

  const center = { x: 200, y: 185 };

  const point = (step: number, radius = 100) => {
    const angle = Math.PI + (Math.PI * step) / 8;

    return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
  };

  const start = point(0);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();

  for (let step = 1; step <= 8; step++) {
    const { x, y } = point(step);
    await page.mouse.move(Math.round(x), Math.round(y));
  }

  // Probe halfway between input events, allowing two CSS pixels for the textured outline.
  const probes = Array.from({ length: 6 }, (_, i) =>
    Array.from({ length: 9 }, (_, j) => point(i + 1.5, 98 + j / 2)),
  );

  const followsArc = (selector: string) => ink.evaluate((layer, { selector, probes }) => {
    const paths = [...layer.querySelectorAll<SVGPathElement>(`:scope ${selector}`)];

    return paths.length > 0 && paths.every((path) => {
      const inverse = path.getScreenCTM()?.inverse();

      return inverse && probes.every((probe) =>
        probe.some(({ x, y }) => path.isPointInFill(new DOMPoint(x, y).matrixTransform(inverse))),
      );
    });
  }, { selector, probes });

  await expect.poll(() => followsArc("> path")).toBe(true);
  await page.mouse.up();
  await expect(ink.locator("> g > path")).toHaveCount(3);
  await expect.poll(() => followsArc("> g > path")).toBe(true);
});

test("a narrow desktop window keeps the pencil cursor and draws without a toggle", async ({ page }) => {
  await page.goto("/");
  await page.locator(".pencil-ink").waitFor({ state: "attached" });
  await page.setViewportSize({ width: 390, height: 740 });
  const toggle = page.getByRole("button", { name: "Draw on page" });
  await expect(toggle).toBeHidden();
  await page.reload();
  await expect(page.locator(".landing")).toHaveCSS("cursor", /pencil-cursor\.svg/);
  await expect(toggle).toBeHidden();
  await page.mouse.move(40, 32);
  await page.mouse.down();
  await page.mouse.move(140, 54, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator(".pencil-ink > g:first-child > path")).toHaveCount(1);
});

for (const width of [320, 390]) {
  test.describe(`touch gestures at ${width}px`, () => {
    test.use({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true });

    test("hiding and showing browser controls keeps the artwork aligned with pencil marks", async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "Toolbar height emulation uses a Chromium DevTools session.");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/");
      const toggle = page.getByRole("button", { name: "Draw on page" });
      await toggle.tap();
      await page.touchscreen.tap(40, 90);
      await toggle.tap();
      const landmarks = page.locator(".wordmark, .site-footer, .pencil-ink > g:first-child > path");
      await expect(landmarks).toHaveCount(3);

      const documentPositions = () => landmarks.evaluateAll((nodes) =>
        nodes.map((node) => Math.round(node.getBoundingClientRect().top + window.scrollY)),
      );

      const before = await documentPositions();
      const input = await page.context().newCDPSession(page);
      await page.evaluate(() => window.scrollTo(0, 40));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      await page.setViewportSize({ width, height: 820 });
      await input.send("Emulation.setSmallViewportHeightDifferenceOverride", { difference: 80 });
      expect(await documentPositions()).toEqual(before);
      await page.setViewportSize({ width, height: 740 });
      await input.send("Emulation.setSmallViewportHeightDifferenceOverride", { difference: 0 });
      expect(await documentPositions()).toEqual(before);
    });

    test("taps only mark the page while the pencil is on", async ({ page }) => {
      await page.goto("/");
      const toggle = page.getByRole("button", { name: "Draw on page" });
      const fill = toggle.locator(".pencil-toggle-fill");
      const marks = page.locator(".pencil-ink > g:first-child > path");
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      await expect(fill).toBeHidden();
      await page.touchscreen.tap(40, 90);
      await expect(marks).toHaveCount(0);
      await toggle.tap();
      await expect(fill).toHaveAttribute("data-boil-state", "playing");
      await expect(fill).toHaveAttribute("data-boil-frames", "3");
      await page.touchscreen.tap(40, 90);
      await expect(marks).toHaveCount(1);
      await page.getByRole("button", { name: /Change the colour theme/ }).tap();
      const icon = await toggle.evaluate((node) => getComputedStyle(node, "::after").backgroundImage);
      expect(icon).toContain("/cobalt-club/pencil-cursor.svg");
      const ink = await marks.first().evaluate((mark) => getComputedStyle(mark).fill);
      await expect(fill).toHaveCSS("background-color", ink);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(fill).toHaveAttribute("data-boil-state", "reduced-motion");
      await expect(fill).toHaveCSS("mask-image", /^url\("data:image\/png;base64,/);
      await toggle.tap();
      await expect(fill).toBeHidden();
      await page.touchscreen.tap(80, 90);
      await expect(marks).toHaveCount(1);
    });

    test("swipes scroll to the footer unless the pencil is switched on", async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "Native touch drags use a Chromium DevTools session.");
      await page.goto("/");
      await page.locator(".pencil-ink").waitFor({ state: "attached" });
      const docs = page.getByRole("link", { name: "Docs", exact: true });
      const toggle = page.getByRole("button", { name: "Draw on page" });
      const marks = page.locator(".pencil-ink > g:first-child > path");
      const input = await page.context().newCDPSession(page);
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      await expect(docs).not.toBeInViewport();
      await swipe(input, width / 2, 360, 0, -220);
      await expect(docs).toBeInViewport({ ratio: 1 });
      await expect(marks).toHaveCount(0);
      await swipe(input, width / 2, 300, 0, 220);
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
      await swipe(input, 40, 90, 105, 8);
      await expect(marks).toHaveCount(0);
      await toggle.tap();
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      await swipe(input, width / 2, 360, 0, -110);
      await expect(marks).toHaveCount(1);
      await expect(docs).not.toBeInViewport();
      await toggle.tap();
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      await swipe(input, width / 2, 360, 0, -220);
      await expect(docs).toBeInViewport({ ratio: 1 });
      await expect(marks).toHaveCount(1);
    });
  });
}
