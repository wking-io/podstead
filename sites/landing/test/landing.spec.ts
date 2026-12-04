import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
});

test("matches the Figma frame geometry and inlines its asset layers", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });

  const heading = await page.locator(".wordmark").boundingBox();
  const button = await page.locator("#start-button").boundingBox();

  expect(heading).not.toBeNull();
  expect(button).not.toBeNull();

  if (!heading || !button) {
    throw new Error("The landing artwork did not render.");
  }

  expect(heading.x).toBeCloseTo(316, 0);
  expect(heading.y).toBeCloseTo(270, 0);
  expect(heading.width).toBeCloseTo(879, 0);
  expect(heading.height).toBeCloseTo(272, 0);
  expect(button.x).toBeCloseTo(548, 0);
  expect(button.y).toBeCloseTo(679, 0);
  expect(button.width).toBe(389);
  expect(button.height).toBe(71);
  await expect(page.locator(".wordmark > svg[data-node-id]")).toHaveCount(16);
  await expect(page.locator(".agent-icons svg[data-node-id]")).toHaveCount(4);

  const fetchedLayers = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((entry) => new URL(entry.name).pathname)
      .filter((path) => /^\/(themes|figma)\/.*\.svg$/.test(path) && !/\/(favicon|pencil-cursor)\.svg$/.test(path)),
  );

  expect(fetchedLayers).toEqual([]);
  await expect(page.locator(".agent-mask")).toHaveCSS("mask-image", /M13 0H0V16H13V0Z/);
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
