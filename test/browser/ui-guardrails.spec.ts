import assert from "node:assert/strict";
import type { Page } from "@playwright/test";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mountDistribution } from "../ui/fixtures";

const spotify = (page: Page) => page.getByRole("region", { name: "Spotify", exact: true });

const openSpotify = async (page: Page) => {
  await page.getByRole("button", { name: /^Spotify\b/ }).click();

  return spotify(page);
};

test("a failed save reopens its row, focuses local recovery and preserves both drafts", async ({
  page,
}) => {
  const control = await mountDistribution(page);
  const row = await openSpotify(page);
  await row.getByLabel("Notes").fill("Keep my Spotify draft");
  await page.getByRole("button", { name: /^Apple Podcasts\b/ }).click();
  const apple = page.getByRole("region", { name: "Apple Podcasts", exact: true });
  await apple.getByLabel("Notes").fill("Keep my Apple draft");
  await openSpotify(page);
  control.failure = "Conflict";
  control.holdSave = true;
  await row
    .getByRole("button", { name: "Save progress", exact: true })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(row.getByRole("status")).toHaveText("Saving…");
  await expect
    .poll(() => control.calls.filter((c) => c.operation === "save_distribution").length)
    .toBe(1);
  await page.getByRole("button", { name: /^Apple Podcasts\b/ }).click();
  control.releaseSave();
  await expect(row.getByRole("alert")).toContainText("Your edits are still here");
  await expect(row.locator(".podstead-feedback-error")).toBeFocused();
  await expect(row.getByLabel("Notes")).toHaveValue("Keep my Spotify draft");
  await expect(apple.getByLabel("Notes")).toHaveValue("Keep my Apple draft");
  await expect(page.getByRole("button", { name: /^Spotify\b/ })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  const bounds = await row.getByRole("alert").boundingBox();
  assert.ok(bounds);
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y).toBeLessThan(page.viewportSize()?.height ?? 1000);
});

test("retry keeps the same idempotency key and never reports a failed request as saved", async ({
  page,
}) => {
  const control = await mountDistribution(page);
  const row = await openSpotify(page);
  await row.getByLabel("Notes").fill("A draft worth keeping");
  control.failure = "Transport";
  await row.getByRole("button", { name: "Save progress", exact: true }).click();
  await expect(row.getByRole("alert")).toContainText("Retry your save");
  await expect(row.getByText("Saved.", { exact: false })).toHaveCount(0);
  control.failure = null;
  await row.getByRole("button", { name: "Save progress", exact: true }).click();
  await expect(row.getByRole("status")).toContainText("Saved.");
  const saves = control.calls.filter((c) => c.operation === "save_distribution");
  expect(saves).toHaveLength(2);
  expect(saves[0].input.idempotencyKey).toBe(saves[1].input.idempotencyKey);
  expect(saves[1].input.record.notes).toBe("A draft worth keeping");
  expect(control.calls.some((c) => c.operation === "distribution_action")).toBe(false);
});

test("invalid listening links point to the field before any write", async ({ page }) => {
  const control = await mountDistribution(page);
  const row = await openSpotify(page);
  await row.getByLabel("Status").selectOption("listed");
  await row.getByRole("button", { name: "Save progress", exact: true }).click();
  const input = row.getByLabel("Listening link");
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(
    row.getByText("Add the listening link before marking the show as listed."),
  ).toBeVisible();
  await input.fill("http://invalid.example");
  await row.getByRole("button", { name: "Save progress", exact: true }).click();
  await expect(input).toBeFocused();
  await expect(
    row.getByText("Enter a full HTTPS listening link, or leave it empty."),
  ).toBeVisible();
  expect(control.calls.filter((c) => c.operation === "save_distribution")).toHaveLength(0);
});

test("expired permission leaves the draft intact and names the recovery", async ({ page }) => {
  const control = await mountDistribution(page);
  const row = await openSpotify(page);
  await row.getByLabel("Notes").fill("Keep this after access expires");
  control.failure = "Forbidden";
  await row.getByRole("button", { name: "Save progress", exact: true }).click();
  await expect(row.getByRole("alert")).toContainText("Ask the owner to restore access");
  await expect(row.getByLabel("Notes")).toHaveValue("Keep this after access expires");
  await expect(row.locator(".podstead-feedback-error")).toBeFocused();
});

test("clipboard fallback is informational and read-only text remains focusable", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new Error("Unavailable");
        },
      },
      configurable: true,
    }),
  );
  await mountDistribution(page, { mode: "read-only" });
  await expect(
    page.getByRole("button", { name: /Ready for platform review.*checks passed/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Copy RSS feed" }).click();
  await expect(page.locator('[data-tone="info"]')).toContainText(
    "Select and copy the feed address.",
  );
  const row = await openSpotify(page);
  await expect(row.getByLabel("Notes")).toHaveAttribute("readonly", "");
  await row.getByLabel("Notes").focus();
  await expect(row.getByLabel("Notes")).toBeFocused();
  await expect(row.getByRole("button", { name: "Save progress", exact: true })).toHaveCount(0);
});

test("unavailable service has a retry and loading and empty states are explicit", async ({
  page,
}) => {
  const control = await mountDistribution(page, { mode: "unavailable" });
  await expect(page.getByRole("alert")).toContainText("service is unavailable");
  control.failLoad = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Platforms", exact: true })).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });
  const loading = await mountDistribution(page, { mode: "loading" });
  await expect(page.getByRole("status")).toHaveText("Loading…");
  loading.releaseLoad();
  await expect(page.getByRole("heading", { name: "Platforms", exact: true })).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });
  await mountDistribution(page, { mode: "empty" });
  await expect(page.getByText("No platforms available.")).toBeVisible();
});

for (const mode of ["ready", "blocked", "read-only", "unavailable"] as const) {
  test(`${mode} has no detected WCAG A/AA violations at phone width`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.emulateMedia({
      colorScheme: mode === "blocked" ? "dark" : "light",
      reducedMotion: "reduce",
    });
    await mountDistribution(page, { mode, long: true });

    if (mode === "unavailable") {
      await expect(page.getByRole("alert")).toBeVisible();
    } else {
      await openSpotify(page);
    }

    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();

    expect(result.violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );

    const targets = await page
      .locator('button:visible, [data-kumo-component="LinkButton"]:visible')
      .evaluateAll((elements) => elements.map((el) => el.getBoundingClientRect()));

    expect(targets.every(({ height, width }) => height >= 44 && width >= 44)).toBe(true);
  });
}

test("200 percent text sizing keeps controls reachable without horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountDistribution(page, { long: true });
  await openSpotify(page);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await expect(page.getByRole("heading", { name: "Distribute podcast", exact: true })).toHaveCSS(
    "font-size",
    "40px",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const trigger = page.getByRole("button", { name: /^Spotify\b/ });
  await trigger.focus();
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});
