import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { artworks, defaultLayout } from "../src/layout-settings";
import type { LayoutMode } from "../src/layout-settings";

test.use({ reducedMotion: "reduce" });

const parts = [".wordmark", "#start-button", ...artworks.map((drawing) => drawing.selector)];

async function offsetsFromCenter(page: Page) {
  return page.evaluate((selectors) => {
    const center = { x: innerWidth / 2, y: innerHeight / 2 };

    return selectors.map((selector) => {
      const box = document.querySelector(selector)?.getBoundingClientRect();

      if (!box) {
        throw new Error(`Missing ${selector}`);
      }

      return [box.left - center.x, box.top - center.y, box.width, box.height].map(Math.round);
    });
  }, parts);
}

for (const [mode, viewport] of [
  ["desktop", { width: 1512, height: 982 }],
  ["mobile", { width: 390, height: 844 }],
] as const satisfies ReadonlyArray<readonly [LayoutMode, { width: number; height: number }]>) {
  test(`the approved ${mode} centers, widths and rotations ignore old browser drafts`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript((layout) => {
      const draft = structuredClone(layout);

      for (const profile of [draft.profiles.desktop, draft.profiles.mobile]) {
        if (profile) {
          profile.drawings.cloud = { x: 50, y: 50, width: 50, rotation: 90 };
        }
      }

      localStorage.setItem("podstead:artwork-layout", JSON.stringify(draft));
    }, defaultLayout);
    await page.goto("/");
    const frame = await page.locator(".landing-design").boundingBox();
    const profile = defaultLayout.profiles[mode];

    if (!frame || !profile) {
      throw new Error(`Approved ${mode} layout is missing`);
    }

    expect(frame.width).toBeCloseTo(profile.viewport.width, 0);
    expect(frame.height).toBeCloseTo(profile.viewport.height, 0);

    for (const drawing of artworks) {
      const placement = profile.drawings[drawing.id];
      const node = page.locator(drawing.selector);
      const bounds = await node.boundingBox();

      if (!bounds) {
        throw new Error(`Drawing missing: ${drawing.id}`);
      }

      expect(bounds.x + bounds.width / 2 - frame.x).toBeCloseTo((frame.width * placement.x) / 100, 0);
      expect(bounds.y + bounds.height / 2 - frame.y).toBeCloseTo((frame.height * placement.y) / 100, 0);
      expect(await node.evaluate((element) => Number.parseFloat(getComputedStyle(element).width))).toBeCloseTo(
        (profile.viewport.width * placement.width) / 100,
        0,
      );
      await expect(node).toHaveCSS("--art-rotation", `${placement.rotation}deg`);
    }
  });
}

for (const [base, tall] of [
  [{ width: 1512, height: 982 }, { width: 1512, height: 1600 }],
  [{ width: 390, height: 844 }, { width: 390, height: 1200 }],
]) {
  test(`extra height at ${base.width}px keeps every part at the same offset from the center`, async ({ page }) => {
    await page.setViewportSize(base);
    await page.goto("/");
    const resting = await offsetsFromCenter(page);
    await page.setViewportSize(tall);
    expect(await offsetsFromCenter(page)).toEqual(resting);
    await page.setViewportSize({ width: Math.round(tall.width * 1.6), height: tall.height });
    expect(await offsetsFromCenter(page)).toEqual(resting);
  });
}

for (const viewport of [
  { width: 1440, height: 700 },
  { width: 1024, height: 600 },
  { width: 320, height: 568 },
]) {
  test(`a short ${viewport.width}×${viewport.height} window scales the composition without overlap`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    const mode = viewport.width > 760 ? "desktop" : "mobile";
    const design = defaultLayout.profiles[mode]?.viewport;
    const frame = await page.locator(".landing-design").boundingBox();
    const heading = await page.locator(".wordmark").boundingBox();
    const button = await page.locator("#start-button").boundingBox();

    if (!design || !frame || !heading || !button) {
      throw new Error("The composition did not render.");
    }

    const scale = frame.width / design.width;
    expect(frame.height / design.height).toBeCloseTo(scale, 3);
    expect(scale).toBeLessThan(1);
    expect(button.y - (heading.y + heading.height)).toBeCloseTo((mode === "desktop" ? 137 : 50.64) * scale, 0);
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });
}
