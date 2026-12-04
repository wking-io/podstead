import { test, expect } from "@playwright/test";
import {
  fixtureAudio,
  mountDistribution,
  mountRelease,
  mountUpload,
  stableFont,
} from "../ui/fixtures";
import { browserOrigin } from "../browser-server";

const origin = browserOrigin();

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
      headers: { Origin: origin },
      data: {
        slug,
        title: "A podcast with a long name about creative work and learning together",
        idempotencyKey: "visual-show-setup-create-v1",
      },
    });

    expect(response.ok(), `Create podcast: ${response.status()} ${await response.text()}`).toBe(
      true,
    );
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
      await page.getByRole("button", { name: /^Spotify\b/ }).click();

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

for (const [width, colorScheme, state, zone, at] of [
  [390, "dark", "dst", "America/Chicago", "2027-03-14T02:30"],
  [320, "light", "past", "America/Chicago", "2026-11-01T09:00"],
  [1280, "light", "future", "Europe/London", "2026-12-04T09:00"],
] as const) {
  test(`release schedule ${state} ${width} ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme });
    await mountRelease(page);
    await page.getByLabel("Timezone").selectOption(zone);
    await page.getByLabel("Publication date and time").fill(at);
    await page.getByLabel("Publication date and time").blur();
    await stableFont(page);
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(`release-schedule-${state}-${width}-${colorScheme}.png`, {
      fullPage: true,
    });
  });
}

const releaseStatusLabels = {
  queued: "Queued",
  scheduled: "Scheduled",
  publishing: "Publishing",
  cancelled: "Cancelled",
} as const;

for (const [width, colorScheme, state] of [
  [390, "light", "queued"],
  [1280, "dark", "scheduled"],
  [320, "dark", "publishing"],
  [390, "dark", "cancelled"],
] as const) {
  test(`release ${state} ${width} ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme });
    await mountRelease(page, state === "scheduled" ? "release-schedule" : "release-publish", state);
    await expect(page.getByText(releaseStatusLabels[state], { exact: true })).toBeVisible();
    await stableFont(page);
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(`release-${state}-${width}-${colorScheme}.png`, {
      fullPage: true,
    });
  });
}

for (const [width, colorScheme, state] of [
  [390, "light", "progress"],
  [320, "dark", "failed"],
] as const) {
  test(`upload ${state} ${width} ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme });
    const control = await mountUpload(page);
    await page.getByLabel("Episode title").fill("Episode 14: Listener questions");
    control.hold = state === "progress";
    control.fail = state === "failed";
    await page.getByLabel("Finished audio").setInputFiles(fixtureAudio);

    if (state === "progress") {
      await expect(page.getByRole("button", { name: "Cancel upload" })).toBeVisible();
    } else {
      await expect(page.getByRole("alert")).toBeVisible();
    }

    await page.getByLabel("Episode title").blur();
    await stableFont(page);
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(`upload-${state}-${width}-${colorScheme}.png`, {
      fullPage: true,
    });
    control.release();
  });
}
