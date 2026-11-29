import assert from "node:assert/strict";
import { Schema } from "effect";
import { DistributionReport } from "../../packages/contracts/src/index";
import { test, expect } from "@playwright/test";

test("distribution deep link, readiness blockers, owner status persistence and mobile layout", async ({
  page,
  request,
}) => {
  const failures: Array<string> = [];
  page.on("pageerror", (error) => failures.push(error.message));
  const slug = `distribution-${Date.now()}`;
  const headers = { Origin: "http://localhost:8788" };
  expect(
    (
      await request.post("/api/shows", { headers, data: { slug, title: "The Independent Signal" } })
    ).status(),
  ).toBe(201);
  const link = `/?show=${slug}&view=distribution`;
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Distribution", exact: true })).toBeVisible();
  await expect(
    page.getByText("Directories cannot fetch localhost feeds.", { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Complete readiness checks first" })).toHaveCount(
    3,
  );
  const spotify = page.locator('[data-directory="spotify"]');
  await spotify.getByLabel("Directory status").selectOption("listed");
  await spotify
    .getByLabel("Podcast listening link")
    .fill("https://open.spotify.com/show/Example123");
  await spotify.getByLabel("Notes").fill("Claimed the existing show. No duplicate submission.");
  await spotify.getByRole("button", { name: "Save status" }).click();
  await expect(spotify.getByText("Owner-reported status", { exact: false })).toBeVisible();
  await expect(spotify.getByRole("link", { name: "View listing" })).toHaveAttribute(
    "href",
    "https://open.spotify.com/show/Example123",
  );
  await page.goto(link);
  await expect(spotify.getByLabel("Directory status")).toHaveValue("listed");
  await expect(spotify.getByLabel("Notes")).toHaveValue(
    "Claimed the existing show. No duplicate submission.",
  );
  await expect(page.locator('[data-directory="podcast_index"]')).toContainText("setup required");
  const response = await request.get(`/api/shows/${slug}/distribution`, { headers });
  const data = Schema.decodeUnknownSync(DistributionReport)(await response.json());
  const apple = data.providers.find((p) => p.id === "apple");
  assert.ok(apple);
  expect(new URL(apple.submitUrl).searchParams.get("submitfeed")).toBe(data.feedUrl);
  await page.screenshot({ path: "test-results/distribution-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { name: "Distribution", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/distribution-mobile.png", fullPage: true });
  await page.getByRole("button", { name: "Back to episodes" }).click();
  await page.getByRole("button", { name: "Distribution", exact: true }).click();
  await expect(spotify.getByLabel("Directory status")).toHaveValue("listed");
  expect(failures).toEqual([]);
});
