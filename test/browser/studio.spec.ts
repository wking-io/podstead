import assert from "node:assert/strict";
import { test, expect } from "@playwright/test";

test("create a show, upload artwork and audio, publish, and listen", async ({ page, request }) => {
  const failures: Array<string> = [];
  page.on("pageerror", (error) => failures.push(error.message));
  await page.goto("/");
  await expect(page.locator("#signed-in")).toHaveText("Local development");
  await expect(page.locator("#logout")).toBeHidden();
  await expect(page.locator("#login")).toBeHidden();
  await expect(page.getByRole("heading", { name: "A home for every story." })).toBeVisible();
  await page.getByRole("button", { name: "+ New podcast", exact: true }).click();
  const dialog = page.locator("#create-dialog");
  await dialog.getByLabel("Podcast name").fill("The Independent Signal");
  const slug = `signal-${Date.now()}`;
  await dialog.getByLabel("Podcast address").fill(slug);
  await dialog.getByRole("button", { name: "Create podcast" }).click();
  const settings = page.locator("#settings-dialog");
  await expect(settings).toBeVisible();
  await settings
    .getByLabel("Description", { exact: true })
    .fill("Conversations about making things, staying curious, and finding your own frequency.");
  await settings.getByLabel("Author", { exact: true }).fill("Independent Voices");
  await settings.getByLabel("Owner email").fill("hello@example.com");

  const cover = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1400;
    canvas.height = 1400;
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      throw new Error("Canvas 2D unavailable");
    }

    ctx.fillStyle = "#28543e";
    ctx.fillRect(0, 0, 1400, 1400);

    return canvas.toDataURL("image/png").split(",")[1];
  });

  await settings.locator('input[type="file"]').setInputFiles({
    name: "cover.png",
    mimeType: "image/png",
    buffer: Buffer.from(cover, "base64"),
  });
  await settings.getByRole("button", { name: "Save settings" }).click();
  await expect(settings).not.toBeVisible();
  await page.getByRole("button", { name: "+ New episode", exact: true }).click();
  const episode = page.locator("#episode-dialog");
  await episode.getByLabel("Episode title").fill("01 — A place to begin");
  await episode
    .getByLabel("Show notes")
    .fill("Why independent publishing still matters, and what we want to make next.");
  await episode.locator('input[type="file"]').setInputFiles({
    name: "episode.mp3",
    mimeType: "audio/mpeg",
    buffer: Buffer.from("ID3-test-audio-bytes"),
  });
  await episode.getByLabel("Duration (seconds)").fill("1200");
  await episode.getByRole("button", { name: "Save episode" }).click();
  await expect(episode).not.toBeVisible();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit ↗" }).click();
  await episode.getByLabel("Visibility").selectOption("published");
  await episode.getByRole("button", { name: "Save episode" }).click();
  await expect(episode).not.toBeVisible();
  await expect
    .poll(async () => {
      const response = await request.get(`/local/shows/${slug}/feed.xml`);

      return response.ok() && (await response.text()).includes("<item>");
    })
    .toBe(true);
  const xml = await (await request.get(`/local/shows/${slug}/feed.xml`)).text();

  const parsed = await page.evaluate((xml) => {
    const doc = new DOMParser().parseFromString(xml, "application/xml");

    return {
      valid: !doc.querySelector("parsererror"),
      url: doc.querySelector("enclosure")?.getAttribute("url"),
    };
  }, xml);

  expect(parsed.valid).toBe(true);
  expect(parsed.url).toContain(`/media/${slug}/`);
  assert.ok(parsed.url);
  expect((await request.head(parsed.url)).status()).toBe(200);
  const seek = await request.get(parsed.url, { headers: { Range: "bytes=0-2" } });
  expect(seek.status()).toBe(206);
  await page.getByRole("button", { name: "Refresh ↻" }).click();
  await page.screenshot({ path: "test-results/studio-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/studio-mobile.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto(`/local/shows/${slug}/index.html`);
  await expect(page.getByRole("heading", { name: "The Independent Signal" })).toBeVisible();
  await expect(page.locator("audio")).toHaveAttribute("preload", "none");
  expect(failures).toEqual([]);
});
