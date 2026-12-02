import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { themes } from "../src/themes";

function rgb(hex: string) {
  return `rgb(${[1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16)).join(", ")})`;
}

test("theme selection changes every palette asset without reload and persists", async ({
  page,
}) => {
  await page.goto("/");
  const loaded = await page.evaluate(() => performance.timeOrigin);
  const selector = page.getByRole("combobox", { name: "Theme", exact: true });

  await expect(page.locator(".reaper-art")).toHaveCSS("background-color", "rgb(166, 0, 121)");

  for (const theme of themes) {
    await selector.selectOption(theme.id);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme.id);
    await expect(page.locator(".reaper-art")).toHaveCSS(
      "background-color",
      rgb(theme.colors.artwork),
    );
    await expect(page.locator(".wordmark image").first()).toHaveAttribute(
      "href",
      `/themes/${theme.id}/d2-fill.svg`,
    );
    await expect(page.locator('.button-depth [fill="var(--theme-face)"]')).toHaveCSS(
      "fill",
      rgb(theme.colors.face),
    );
    await expect(page.locator('.button-depth [fill="var(--theme-shadow)"]')).toHaveCSS(
      "fill",
      rgb(theme.colors.shadow),
    );
  }

  expect(await page.evaluate(() => performance.timeOrigin)).toBe(loaded);
  await page.getByRole("button", { name: "Next theme", exact: true }).click();
  await expect(selector).toHaveValue("original");
  await page.getByRole("button", { name: "Previous theme", exact: true }).click();
  await expect(selector).toHaveValue("turquoise-fizz");
  await page.reload();
  await expect(selector).toHaveValue("turquoise-fizz");
});

test("each drawing parameter changes the live mask, reset reproduces the default", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const artwork = page.locator(".reaper-art");

  await expect(artwork).toHaveAttribute("data-render-revision", /\d+/);
  const original = await artwork.evaluate((node) => node.style.maskImage);

  await page.locator("#sketch-controls summary").click();
  await expect(page.getByLabel("Paper tooth", { exact: true })).toHaveValue("1.5");
  await expect(page.getByLabel("Texture size", { exact: true })).toHaveValue("3.4");

  for (const [label, value] of [
    ["Line weight", "1.6"],
    ["Pressure", "0.6"],
    ["Hand drift", "0.3"],
    ["Paper tooth", "0"],
    ["Texture size", "5"],
  ]) {
    await page.getByRole("button", { name: "Reset sketch", exact: true }).click();
    await expect.poll(() => artwork.evaluate((node) => node.style.maskImage)).toBe(original);
    await page.getByLabel(label, { exact: true }).fill(value);
    await expect.poll(() => artwork.evaluate((node) => node.style.maskImage)).not.toBe(original);
  }

  await page.getByRole("button", { name: "Reset sketch", exact: true }).click();
  await expect.poll(() => artwork.evaluate((node) => node.style.maskImage)).toBe(original);
  await page.getByLabel("Drawing tool", { exact: true }).selectOption("graphite");
  await expect.poll(() => artwork.evaluate((node) => node.style.maskImage)).not.toBe(original);
  await page.getByLabel("Seed", { exact: true }).fill("SAVED-EDITION");
  await expect(artwork).toHaveAttribute("data-seed", "SAVED-EDITION");
  await page.reload();
  await expect(artwork).toHaveAttribute("data-seed", "SAVED-EDITION");
});

test("custom ink, recipe import, and export retain transparency and settings", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.locator("#sketch-controls summary").click();
  await page.getByRole("button", { name: "Next theme", exact: true }).click();
  await page.getByLabel("Follow theme color").uncheck();
  await expect(page.locator(".reaper-art")).toHaveCSS(
    "background-color",
    rgb(themes[1].colors.artwork),
  );
  await page.getByRole("combobox", { name: "Theme", exact: true }).selectOption("original");
  await page.getByLabel("Ink color", { exact: true }).fill("#123456");
  await expect(page.getByLabel("Follow theme color")).not.toBeChecked();
  await page.getByRole("button", { name: "Next theme", exact: true }).click();
  await expect(page.locator(".reaper-art")).toHaveCSS("background-color", "rgb(18, 52, 86)");
  await page.getByLabel("Follow theme color").check();
  await expect(page.locator(".reaper-art")).toHaveCSS(
    "background-color",
    rgb(themes[1].colors.artwork),
  );
  const before = await page.locator(".reaper-art").evaluate((node) => node.style.maskImage);

  await page.locator("#sketch-file").setInputFiles("test/fixtures/invalid-reaper.json");
  await expect(page.locator("#sketch-status")).toContainText("valid Reaper recipe");
  expect(await page.locator(".reaper-art").evaluate((node) => node.style.maskImage)).toBe(before);
  const recipeDownload = page.waitForEvent("download");

  await page.getByRole("button", { name: "Save recipe", exact: true }).click();
  const saved = await recipeDownload;
  const path = await saved.path();

  if (!path) {
    throw new Error("The recipe download is missing.");
  }

  await page.getByLabel("Line weight", { exact: true }).fill("2");
  await page.locator("#sketch-file").setInputFiles(path);
  await expect(page.getByLabel("Line weight", { exact: true })).toHaveValue("1");
  await page.getByLabel("Export resolution", { exact: true }).selectOption("1");
  const pngDownload = page.waitForEvent("download");

  await page.getByRole("button", { name: "Export PNG", exact: true }).click();
  expect((await pngDownload).suggestedFilename()).toBe("reaper.png");
  await expect(page.locator("#sketch-status")).toContainText("900 × 1113");
});

for (const width of [320, 390, 1512]) {
  test(`sketch controls and inspector are accessible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 982 });
    await page.goto("/");
    await page.locator("#sketch-controls summary").click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
      false,
    );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole("button", { name: "Inspect texture", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Texture preview" })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Inspect texture", exact: true })).toBeFocused();
  });
}
