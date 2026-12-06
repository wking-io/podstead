import { test, expect } from "@playwright/test";
import { mountDistribution } from "../test/ui/fixtures";
import { TaskViewContext } from "../packages/contracts/src/index";
import { paint, repeated, saveResults, seed } from "./browser-support";
import type { Result } from "./harness";

type ViewId = (typeof TaskViewContext.Type)["view"];

const viewIds = TaskViewContext.fields.view.literals;

const headings: Record<ViewId, string> = {
  "show-setup": "Set up podcast",
  "episode-create": "Create episode",
  "episode-review": "Review episode",
  "release-publish": "Publish release",
  "release-schedule": "Schedule release",
  "episode-correct": "Correct episode",
  distribution: "Distribute podcast",
};

for (const width of [390, 1280]) {
  test(`task views and recovery at ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    const { slug, episode, release } = await seed(request, page);
    const results: Array<Result> = [];

    for (const view of viewIds) {
      const context = new URLSearchParams({ view, slug, id: episode.id, releaseId: release.id });
      results.push(
        await repeated(`view/${view}/${width}/ready`, async () => {
          await page.goto(`/task/index.html?${context}`);
          await expect(
            page.getByRole("heading", { name: headings[view], exact: true }),
          ).toBeVisible();

          if (view === "distribution") {
            await expect(
              page.getByRole("heading", { name: "Platforms", exact: true }),
            ).toBeVisible();
          }

          await expect(page.getByRole("alert")).toHaveCount(0);
          await paint(page);
        }),
      );
    }

    await page.route("**/api/v1/get_podcast", (route) =>
      route.fulfill({
        status: 503,
        json: { error: { code: "Transport", message: "Benchmark unavailable", retryable: true } },
      }),
    );
    results.push(
      await repeated(`view/content/${width}/failed`, async () => {
        await page.goto(`/task/index.html?view=show-setup&slug=${slug}`);
        await expect(page.getByRole("alert")).toContainText("Benchmark unavailable");
        await paint(page);
      }),
    );
    await page.unroute("**/api/v1/get_podcast");
    results.push(
      await repeated(`view/content/${width}/missing`, async () => {
        await page.goto("/task/index.html?view=show-setup&slug=benchmark-missing");
        await expect(
          page.getByRole("heading", { name: "Create podcast", exact: true }),
        ).toBeVisible();
        await paint(page);
      }),
    );
    await page.goto(`/task/index.html?view=show-setup&slug=${slug}`);
    await expect(page.getByLabel("Show title")).toBeVisible();
    await page.route("**/api/v1/validate", (route) =>
      route.fulfill({
        status: 503,
        json: { error: { code: "Transport", message: "Unavailable", retryable: true } },
      }),
    );
    results.push(
      await repeated(
        `view/task/${width}/recoverable`,
        async () => {
          await page.getByRole("button", { name: "Save private revision", exact: true }).click();
          await expect(
            page.getByText("Saved. Readiness checks are unavailable.", { exact: true }),
          ).toBeVisible();
          await paint(page);
        },
        async () => {
          await page.reload();
          await expect(page.getByLabel("Show title")).toBeVisible();
          await page
            .getByLabel("Show title")
            .fill(`Benchmark podcast ${crypto.randomUUID().slice(0, 8)}`);
        },
      ),
    );
    await page.unroute("**/api/v1/validate");
    results.push(
      await repeated(
        `view/task/${width}/complete`,
        async () => {
          await page.getByRole("button", { name: "Save private revision", exact: true }).click();
          await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
          await paint(page);
        },
        async () => {
          await page.reload();
          await expect(page.getByLabel("Show title")).toBeVisible();
          await page
            .getByLabel("Show title")
            .fill(`Benchmark podcast ${crypto.randomUUID().slice(0, 8)}`);
        },
      ),
    );
    await saveResults(`views-${width}`, results, page);
  });
}

test("distribution empty, blocked, read-only, loading, failure and conflict rendering", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const results: Array<Result> = [];

  for (const mode of ["empty", "blocked", "read-only", "unavailable", "loading"] as const) {
    results.push(
      await repeated(
        `view/distribution/${mode}`,
        async () => {
          const control = await mountDistribution(page, { mode });

          if (mode === "unavailable") {
            await expect(page.getByRole("alert")).toBeVisible();
          } else if (mode === "loading") {
            await expect(page.getByText("Loading…", { exact: true })).toBeVisible();
            control.releaseLoad();
          } else {
            await expect(
              page.getByRole("heading", { name: "Platforms", exact: true }),
            ).toBeVisible();
          }

          await paint(page);
        },
        async () => {
          await page.unrouteAll({ behavior: "wait" });
        },
      ),
    );
  }

  const control = await mountDistribution(page);
  await page.getByRole("button", { name: /^Spotify\b/ }).click();
  control.failure = "Conflict";
  results.push(
    await repeated(
      "view/distribution/conflict",
      async () => {
        await page.getByRole("button", { name: "Save progress", exact: true }).click();
        await expect(page.getByRole("alert")).toContainText("Your edits are still here");
        await paint(page);
      },
      async () => {
        await page
          .getByRole("region", { name: "Spotify", exact: true })
          .getByLabel("Notes")
          .fill(crypto.randomUUID());
      },
    ),
  );
  await saveResults("distribution-views", results, page);
});
