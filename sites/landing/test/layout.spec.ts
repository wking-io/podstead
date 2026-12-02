import { expect, test } from "@playwright/test";
import { artworks, defaultLayout } from "../src/layout-settings";

test.use({ reducedMotion: "reduce" });

test("the approved desktop centers, widths and rotations ignore old browser drafts", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await page.addInitScript((layout) => {
    const draft = structuredClone(layout);

    if (draft.profiles.desktop) {
      draft.profiles.desktop.drawings.cloud = { x: 50, y: 50, width: 50, rotation: 90 };
    }

    localStorage.setItem("podstead:artwork-layout", JSON.stringify(draft));
  }, defaultLayout);
  await page.goto("/");
  const stage = await page.locator(".landing").boundingBox();
  const profile = defaultLayout.profiles.desktop;

  if (!stage || !profile) {
    throw new Error("Approved desktop layout is missing");
  }

  for (const drawing of artworks) {
    const placement = profile.drawings[drawing.id];
    const node = page.locator(drawing.selector);
    const bounds = await node.boundingBox();

    if (!bounds) {
      throw new Error(`Drawing missing: ${drawing.id}`);
    }

    expect(bounds.x + bounds.width / 2 - stage.x).toBeCloseTo(stage.width * placement.x / 100, 0);
    expect(bounds.y + bounds.height / 2 - stage.y).toBeCloseTo(stage.height * placement.y / 100, 0);
    expect(await node.evaluate(element => Number.parseFloat(getComputedStyle(element).width))).toBeCloseTo(stage.width * placement.width / 100, 0);
    await expect(node).toHaveCSS("--art-rotation", `${placement.rotation}deg`);
  }
});

for (const width of [320, 390, 760]) {
  test(`mobile retains independent responsive placement at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 982 });
    await page.goto("/");
    await expect(page.locator(".artwork-fixed")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    const cloud = await page.locator(".cloud-art").boundingBox();
    expect(cloud?.width).toBeLessThanOrEqual(210);
    await page.setViewportSize({ width: 761, height: 982 });
    await expect(page.locator(".artwork-fixed")).toHaveCount(4);
    await page.setViewportSize({ width, height: 982 });
    await expect(page.locator(".artwork-fixed")).toHaveCount(0);
  });
}
