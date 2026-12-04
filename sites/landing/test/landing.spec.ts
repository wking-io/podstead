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

for (const [width, colorScheme] of [
  [320, "light"],
  [390, "dark"],
  [1512, "light"],
] as const) {
  test(
    `responsive, accessible layout at ${width}px in ${colorScheme} mode`,
    { tag: "@smoke" },
    async ({ page }) => {
      await page.setViewportSize({ width, height: 982 });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await expect(page.getByRole("heading", { name: "Podstead", level: 1 })).toBeAttached();
      await expect(page.getByRole("button", { name: "Get Started For Free" })).toBeVisible();
      await expect(page.locator(".agent-art")).toHaveAttribute("data-ready", "true");
      await expect(page.locator("html")).toHaveAttribute("data-artwork-preparation", "prepared");
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
        false,
      );
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      const button = await page.locator("#start-button").boundingBox();
      expect(button?.height).toBeGreaterThanOrEqual(44);

      const footer = page.getByRole("contentinfo");
      await expect(footer).not.toBeInViewport();
      await footer.scrollIntoViewIfNeeded();
      const docs = page.getByRole("link", { name: "Docs", exact: true });
      const source = page.getByRole("link", { name: "Source on GitHub" });
      await expect(docs).toBeInViewport();
      await expect(source).toBeInViewport();
      await expect(page.locator(".docs-label")).toHaveCSS("opacity", "0");
      await expect(source.locator(".resource-label")).toHaveCount(0);

      const left = await docs.boundingBox();
      const right = await source.boundingBox();
      const copyright = await page.locator(".footer-copyright").boundingBox();
      const divider = await page.locator(".footer-divider").boundingBox();

      if (!left || !right || !copyright || !divider) {
        throw new Error("Footer content did not render.");
      }

      expect(left.x + left.width).toBeLessThan(right.x);
      expect(left.y).toBe(right.y);
      expect(divider.y + divider.height).toBeLessThan(left.y);
      expect(copyright.x + copyright.width).toBeLessThan(left.x);
      expect(width - right.x - right.width).toBeLessThanOrEqual(24);

      for (const box of [left, right]) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }

      const ink = await page
        .locator(".reaper-art")
        .evaluate((node) => getComputedStyle(node).backgroundColor);

      for (const selector of [
        ".docs-icon",
        ".github-icon",
        ".docs-label",
        ".footer-divider",
        ".footer-lettering",
      ]) {
        await expect(page.locator(selector)).toHaveCSS("background-color", ink);
      }
    },
  );
}
