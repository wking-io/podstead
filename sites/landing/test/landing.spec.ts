import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
});

test("matches the Figma frame geometry and uses its local asset layers", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });

  const heading = await page.locator(".wordmark").boundingBox();
  const button = await page.locator("#start-button").boundingBox();

  expect(heading).not.toBeNull();
  expect(button).not.toBeNull();

  if (!heading || !button) {
    throw new Error("The landing artwork did not render.");
  }

  expect(heading.x).toBeCloseTo(316, 0);
  expect(heading.y).toBeCloseTo(327, 0);
  expect(heading.width).toBeCloseTo(879, 0);
  expect(heading.height).toBeCloseTo(272, 0);
  expect(button.x).toBeCloseTo(548, 0);
  expect(button.y).toBeCloseTo(736, 0);
  expect(button.width).toBe(389);
  expect(button.height).toBe(71);
  await expect(page.locator(".wordmark image")).toHaveCount(16);
  await expect(page.locator(".button-art img")).toHaveCount(4);

  const paths = await page.evaluate(() => {
    const images = Array.from(
      document.querySelectorAll<HTMLImageElement>(".button-art img"),
      (image) => new URL(image.src).pathname,
    );

    const layers = Array.from(
      document.querySelectorAll<SVGImageElement>(".wordmark image"),
      (image) => image.href.baseVal,
    );

    return [...images, ...layers, "/figma/agent-4-mask.svg"];
  });

  expect(new Set(paths).size).toBe(21);

  for (const path of paths) {
    expect(path).toMatch(/^\/(themes\/original|figma)\/.*\.svg$/);

    const response = await page.request.get(path);

    expect(response.ok()).toBe(true);
    expect(Number(response.headers()["content-length"])).toBeGreaterThan(100);
  }

  await expect(page.locator(".agent-mask")).toHaveCSS("mask-image", /agent-4-mask.svg/);
  await expect(page.locator("audio")).toHaveCount(0);
});

for (const width of [320, 390, 1512]) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`responsive, accessible layout at ${width}px in ${colorScheme} mode`, async ({ page }) => {
      await page.setViewportSize({ width, height: 982 });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await expect(page.getByRole("heading", { name: "Podstead", level: 1 })).toBeAttached();
      await expect(page.getByRole("button", { name: "Get Started For Free" })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      ).toBe(false);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

      const bounds = await page.locator("#start-button").boundingBox();

      expect(bounds?.height).toBeGreaterThanOrEqual(44);
    });
  }
}
