import { test, expect } from "@playwright/test";
import { mountDistribution, stableFont } from "../ui/fixtures";

for (const width of [320, 390, 1280]) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`distribution ${width} ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme });
      await mountDistribution(page, { long: width === 320 });
      await expect(page.getByRole("heading", { name: "Platforms", exact: true })).toBeVisible();
      await stableFont(page);
      await page.mouse.move(0, 0);
      await expect(page).toHaveScreenshot(`distribution-${width}-${colorScheme}.png`, {
        fullPage: true,
      });
    });
  }
}

for (const [width, colorScheme] of [
  [320, "light"],
  [390, "dark"],
  [1280, "light"],
] as const) {
  test(`show setup sibling ${width} ${colorScheme}`, async ({ page, request }) => {
    const slug = "visual-show-setup-v1";

    const response = await request.post("/api/v1/create_podcast", {
      headers: { Origin: "http://localhost:8788" },
      data: {
        slug,
        title: "A podcast with a long name about creative work and learning together",
        idempotencyKey: "visual-show-setup-create-v1",
      },
    });

    expect(response.ok()).toBe(true);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme });
    await page.goto(`/task/index.html?view=show-setup&slug=${slug}`);
    await expect(page.getByRole("heading", { name: "Set up podcast", exact: true })).toBeVisible();
    await stableFont(page);
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(`show-setup-${width}-${colorScheme}.png`, {
      fullPage: true,
    });
  });
}

for (const state of ["blocked", "read-only", "conflict", "unavailable"] as const) {
  test(`distribution ${state}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const control = await mountDistribution(page, { mode: state === "conflict" ? "ready" : state });

    if (state === "unavailable") {
      await expect(page.getByRole("alert")).toBeVisible();
    } else {
      await page.getByRole("button", { name: "Spotify details", exact: true }).click();

      if (state === "conflict") {
        control.failure = "Conflict";
        await page
          .getByRole("region", { name: "Spotify", exact: true })
          .getByLabel("Notes")
          .fill("My changes stay here while I compare the saved version.");
        await page.getByRole("button", { name: "Save progress", exact: true }).click();
        await expect(page.getByRole("alert")).toContainText("Your edits are still here");
      }
    }

    await stableFont(page);
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(`distribution-${state}.png`, { fullPage: true });
  });
}
