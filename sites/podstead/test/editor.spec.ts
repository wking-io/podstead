import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Download PNG", exact: true })).toBeEnabled();
  await expect(page.locator("canvas")).toHaveAttribute("data-ready", "true");
});

const pixels = (page: Page) =>
  page.locator("canvas").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());

const strip = async (page: Page, left: number, width: number) => {
  await expect(page.locator("canvas")).toHaveAttribute("data-ready", "true");

  return page.locator("canvas").evaluate(
    (canvas: HTMLCanvasElement, rect) => {
      const copy = document.createElement("canvas");
      copy.width = rect.width;
      copy.height = canvas.height;
      const context = copy.getContext("2d");

      if (!context) {
        throw new Error("Canvas context is unavailable.");
      }

      context.drawImage(
        canvas,
        rect.left,
        0,
        rect.width,
        canvas.height,
        0,
        0,
        rect.width,
        canvas.height,
      );

      return copy.toDataURL();
    },
    { left, width },
  );
};

test("end distortion leaves the center pixel-identical even at extreme settings", async ({
  page,
}) => {
  await page.getByLabel("End reach", { exact: true }).fill("40");
  await page.getByLabel("Stretch", { exact: true }).fill("100");
  await page.getByLabel("Ripple", { exact: true }).fill("100");
  await page.getByLabel("Echoes", { exact: true }).fill("100");
  await page.getByLabel("Wave count", { exact: true }).fill("3");
  await page.getByRole("button", { name: "Fine tuning details", exact: true }).click();
  await page.getByLabel("Falloff", { exact: true }).fill("1");
  await page.getByLabel("Wave position", { exact: true }).fill("155");
  const center = await strip(page, 520, 160);
  const distorted = await pixels(page);
  await page.getByRole("button", { name: "Show original", exact: true }).click();
  expect(await strip(page, 520, 160)).toBe(center);
  expect(await pixels(page)).not.toBe(distorted);
});

for (const [region, left] of [
  ["left", 600],
  ["right", 0],
] as const) {
  test(`${region} end leaves the opposite half unchanged and presets preserve the selection`, async ({
    page,
  }) => {
    await page.getByLabel("Apply to", { exact: true }).selectOption(region);
    await page.getByRole("button", { name: "Echo", exact: true }).click();
    await expect(page.getByLabel("Apply to", { exact: true })).toHaveValue(region);
    await expect(page.getByRole("button", { name: "Echo", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const opposite = await strip(page, left, 600);
    const distorted = await pixels(page);
    await page.getByRole("button", { name: "Show original", exact: true }).click();
    expect(await strip(page, left, 600)).toBe(opposite);
    expect(await pixels(page)).not.toBe(distorted);
  });
}

test("presets, keyboard ranges, comparison, and reset alter the rendered output", async ({
  page,
}) => {
  const initial = await pixels(page);
  await page.getByLabel("Stretch", { exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByLabel("Stretch", { exact: true })).toHaveValue("61");
  await expect.poll(() => pixels(page)).not.toBe(initial);
  await page.getByRole("button", { name: "Show original", exact: true }).click();
  await expect.poll(() => pixels(page)).not.toBe(initial);
  const clean = await pixels(page);
  await page.getByRole("button", { name: "Show effect", exact: true }).click();
  await expect.poll(() => pixels(page)).not.toBe(clean);
  await page.getByRole("button", { name: "Reset effect", exact: true }).click();
  await expect.poll(() => pixels(page)).toBe(initial);

  for (const preset of ["Liquid", "Echo", "Clean"]) {
    await page.getByRole("button", { name: preset, exact: true }).click();
    await expect.poll(() => pixels(page)).not.toBe(initial);
  }
});

test("exports the rendered PNG with the selected size and alpha channel", async ({ page }) => {
  await page.getByRole("button", { name: "Color and export details", exact: true }).click();
  await page.getByLabel("Transparent background", { exact: true }).check();
  await page.getByRole("button", { name: "Black on orange", exact: true }).click();
  await expect(page.getByLabel("Transparent background", { exact: true })).not.toBeChecked();
  await page.getByRole("button", { name: "White on black", exact: true }).click();
  await page.getByLabel("Transparent background", { exact: true }).check();
  await page.getByLabel("PNG size", { exact: true }).selectOption("1200");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PNG", exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("podstead-elastic.png");
  const path = await download.path();

  if (!path) {
    throw new Error("The PNG download did not produce a file.");
  }

  const buffer = await readFile(path);
  expect(buffer.readUInt32BE(16)).toBe(1200);
  expect(buffer.readUInt32BE(20)).toBe(600);

  const alpha = await page.evaluate(
    async (data) => {
      const img = new Image();
      img.src = data;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");

      if (!ctx) {
        throw new Error("Canvas context is unavailable.");
      }

      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let solid = 0;

      for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i] === 255) {
          solid++;
        }
      }

      return { corner: pixels[3], solid };
    },
    `data:image/png;base64,${buffer.toString("base64")}`,
  );

  expect(alpha.corner).toBe(0);
  expect(alpha.solid).toBeGreaterThan(10_000);
});

test("editable text has an honest font label, empty state, and recoverable upload errors", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Text and font details", exact: true }).click();
  await page.getByLabel("Source", { exact: true }).selectOption("system");
  await expect(page.getByText("Arial · editable preview", { exact: true })).toBeVisible();
  await page.getByLabel("Text", { exact: true }).fill("");
  await expect(page.getByRole("button", { name: "Download PNG", exact: true })).toBeDisabled();
  await expect(page.getByText("Enter some text to see the effect.")).toBeVisible();
  await page.getByLabel("Text", { exact: true }).fill("A DIFFERENT WORD");
  await page
    .getByLabel("Load font", { exact: true })
    .setInputFiles({ name: "invalid.otf", mimeType: "font/otf", buffer: Buffer.from("invalid") });
  await expect(page.getByRole("alert")).toContainText("That font could not load");
  await expect(page.getByLabel("Text", { exact: true })).toHaveValue("A DIFFERENT WORD");
  await page.getByLabel("Load font", { exact: true }).setInputFiles({
    name: "test.woff2",
    mimeType: "font/woff2",
    buffer: await readFile(
      new URL(import.meta.resolve("@fontsource/inter/files/inter-latin-900-normal.woff2")),
    ),
  });
  await expect(page.getByLabel("Source", { exact: true })).toHaveValue("custom");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download PNG", exact: true })).toBeEnabled();
});

test("wordmark failure recovers without losing the effect", async ({ page }) => {
  await page.route("**/podstead-source.jpg", (route) => route.abort());
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("could not load");
  await page.getByLabel("Stretch", { exact: true }).fill("75");
  await page.unroute("**/podstead-source.jpg");
  await page.getByRole("button", { name: "Reload wordmark", exact: true }).click();
  await expect(page.getByRole("button", { name: "Download PNG", exact: true })).toBeEnabled();
  await expect(page.getByLabel("Stretch", { exact: true })).toHaveValue("75");
});

for (const width of [320, 390, 1280]) {
  test(`accessible controls and no overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });

    for (const title of ["Fine tuning", "Text and font", "Color and export"]) {
      await page.getByRole("button", { name: `${title} details`, exact: true }).click();
    }

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();

    expect(results.violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}
