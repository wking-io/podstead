import { test, expect } from "@playwright/test";

for (const width of [320, 390, 1280]) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`${width} ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme });
      await page.goto("/");
      await expect(page.getByRole("button", { name: "Download PNG", exact: true })).toBeEnabled();
      await expect(page.locator("canvas")).toHaveAttribute("data-ready", "true");
      await page.mouse.move(0, 0);
      await expect(page).toHaveScreenshot(`editor-${width}-${colorScheme}.png`, {
        fullPage: true,
        maxDiffPixelRatio: 0.002,
      });
    });
  }
}

test("expanded controls, font error, and focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");

  for (const title of ["Fine tuning", "Text and font", "Color and export"]) {
    await page.getByRole("button", { name: `${title} details`, exact: true }).click();
  }

  await page
    .getByLabel("Load font", { exact: true })
    .setInputFiles({ name: "invalid.otf", mimeType: "font/otf", buffer: Buffer.from("invalid") });
  await expect(page.getByRole("alert")).toBeVisible();
  await page.keyboard.press("Tab");
  await page.getByLabel("Wave position", { exact: true }).focus();
  await expect(page).toHaveScreenshot("editor-expanded-error-focus.png", {
    fullPage: true,
    maxDiffPixelRatio: 0.002,
  });
});
