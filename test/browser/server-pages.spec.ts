import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { renderConsentPage } from "../../src/consent-page";
import { renderPage } from "../../src/render";
import type { PublishedEpisode } from "../../src/render";
import type { Show } from "../../packages/contracts/src/index";

const baseShow: Show = {
  slug: "demo-show",
  revision: 2,
  title: "Demo Show",
  description: "Weekly conversations about independent audio.",
  author: "Host Name",
  email: "host@example.com",
  language: "en",
  categories: [{ category: "Technology" }],
  copyrightNotice: { mode: "automatic", holder: "" },
  explicit: false,
  type: "episodic",
  cover: null,
  feedLimit: 200,
  publicPages: true,
  locked: true,
  website: null,
};

const baseEpisode: PublishedEpisode = {
  id: "ep-1",
  guid: "guid-ep-1",
  revision: 2,
  createdAt: "2026-11-20T12:00:00.000Z",
  publishAt: "2026-11-25T15:00:00.000Z",
  title: "Working episode title",
  description: "Updated show notes for the episode.",
  audio: { key: "audio/ep-1.mp3", bytes: 2_621_440, type: "audio/mpeg" },
  duration: 125,
  durationProvenance: "supplied",
  explicit: false,
  type: "full",
  season: null,
  number: 1,
  markers: [
    { id: "m-1", offset: 0, title: "Intro", url: null },
    { id: "m-2", offset: 65, title: "Main topic", url: null },
  ],
  contentLinks: [
    { href: "https://www.youtube.com/watch?v=T_QNF44ui34", label: "Watch on YouTube" },
  ],
  transcripts: [
    {
      file: {
        key: "uploads/demo-show/transcript.srt",
        bytes: 19_747,
        type: "application/x-subrip",
      },
      language: null,
      captions: true,
    },
  ],
};

test("OAuth consent page follows UI guidelines in light and dark mode and preserves selections on error", async ({
  page,
}, testInfo) => {
  const html = renderConsentPage({
    clientName: "Claude Desktop",
    clientDomain: "claude.ai",
    redirectHost: "127.0.0.1:5643",
    redirectIsLoopback: true,
    handle: "handle-123",
    shows: [
      { slug: "demo-show", title: "Demo Show" },
      { slug: "second-show", title: "Second Show" },
    ],
    capabilities: ["podcasts:read", "drafts:write", "releases:publish", "releases:schedule"],
    selectedShows: ["demo-show"],
    selectedCapabilities: ["podcasts:read", "drafts:write"],
    error: "Choose at least one podcast.",
  });

  await page.setContent(html);
  await expect(page.getByRole("alert")).toHaveText("Choose at least one podcast.");
  await expect(page.getByText("View podcasts and episodes")).toBeVisible();
  await expect(page.getByText("Publish releases")).toBeVisible();
  await expect(page.getByText("drafts:write")).toHaveCount(0);
  await expect(page.getByText("releases:publish")).toHaveCount(0);
  await expect(page.locator('input[name="show"][value="demo-show"]')).toBeChecked();
  await expect(page.locator('input[name="show"][value="second-show"]')).not.toBeChecked();
  await expect(page.locator('input[name="capability"][value="drafts:write"]')).toBeChecked();
  await expect(
    page.locator('input[name="capability"][value="releases:publish"]'),
  ).not.toBeChecked();

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });

    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: testInfo.outputPath(`consent-${width}-${colorScheme}.png`),
        fullPage: true,
      });
    }

    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();

    expect(axe.violations).toEqual([]);
  }
});

test("public listening page supports dark mode and interactive chapter markers", async ({
  page,
}, testInfo) => {
  const html = renderPage(baseShow, [baseEpisode], "https://media.example.com");
  await page.setContent(html);

  await page.emulateMedia({ colorScheme: "light" });
  const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: "dark" });
  const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(darkBg).not.toBe(lightBg);

  await page.getByText("Chapters (2)").click();
  await expect(page.getByRole("button", { name: /1:05.*Main topic/ })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: testInfo.outputPath("public-page-390-dark.png"),
    fullPage: true,
  });
});
