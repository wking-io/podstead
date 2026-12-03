import { expect, test } from "@playwright/test";
import { themes } from "../src/themes";

function hexToRgb(hex = "") {
  const [red, green, blue] = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));

  return `rgb(${red}, ${green}, ${blue})`;
}

test("the first visit shows Original and each reload shows a different theme", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(255, 78, 207)");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#FF4ECF");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "/themes/original/favicon.svg");

  let previous = "original";

  for (let reload = 0; reload < 3; reload += 1) {
    await page.reload();
    const current = await page.locator("html").getAttribute("data-theme");
    expect(current).not.toBe(previous);
    expect(current).not.toBe("original");
    const theme = themes.find((candidate) => candidate.id === current);
    expect(theme).toBeDefined();
    const letter = page.locator('[data-node-id="2308:656"] path');
    await expect(letter.first()).toHaveCSS("fill", hexToRgb(theme?.colors.face));
    await expect(letter.last()).toHaveCSS("fill", hexToRgb(theme?.wordmarkShadow ?? theme?.colors.shadow));
    previous = current ?? "";
  }
});

test("clicking the cloud switches to the next theme without a reload", async ({ page }) => {
  await page.goto("/");
  let navigations = 0;
  page.on("framenavigated", () => navigations++);
  const next = themes[1];
  await page.getByRole("button", { name: /Change the colour theme/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", next.id);
  await expect(page.locator("html")).toHaveCSS("background-color", hexToRgb(next.colors.background));
  await expect(page.locator(".sink-art")).toHaveCSS("background-color", hexToRgb(next.colors.artwork));
  await expect(page.locator('[data-node-id="2308:656"] path').first()).toHaveCSS("fill", hexToRgb(next.colors.face));
  expect(await page.evaluate(() => localStorage.getItem("podstead:theme"))).toBe(next.id);
  expect(navigations).toBe(0);
});

test("the palette, wordmark, button and still drawings render without the application script", async ({ page }) => {
  await page.route(/\/src\/main\.ts(?:\?|$)|\/assets\/index-[^/]+\.js$/, (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(255, 78, 207)");
  await expect(page.getByRole("heading", { name: "Podstead", level: 1 })).toBeVisible();
  await expect(page.locator(".wordmark > svg")).toHaveCount(16);
  await expect(page.getByRole("button", { name: "Get Started For Free" })).toBeVisible();

  for (const selector of [".agent-art", ".sink-art", ".reaper-art", ".cloud-art"]) {
    await expect(page.locator(selector)).toHaveCSS("mask-image", /^url\("data:image\/png;base64,/);
  }

  const requested = await page.evaluate(() =>
    performance.getEntriesByType("resource").some((entry) => entry.name.includes("/artwork/frames/")),
  );

  expect(requested).toBe(false);
});

for (const method of ["getItem", "setItem"] as const) {
  test(`unavailable storage (${method}) keeps the permanent design usable`, async ({ page }) => {
    await page.addInitScript((blockedMethod) => {
      Object.defineProperty(Storage.prototype, blockedMethod, {
        value: () => { throw new Error("Storage unavailable"); },
      });
    }, method);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
    await expect(page.locator(".agent-art")).toHaveAttribute("data-ready", "true");
    await expect(page.getByRole("button", { name: "Get Started For Free" })).toBeVisible();
  });
}

for (const theme of themes) {
  test(`${theme.name} source assets retain their exact palette`, async ({ request }) => {
    const fill = await request.get(`/themes/${theme.id}/p-fill.svg`);
    const stroke = await request.get(`/themes/${theme.id}/p-stroke.svg`);
    const corner = await request.get(`/themes/${theme.id}/button-corner.svg`);

    for (const role of ["face", "highlight", "underside", "shadow"] as const) {
      const color = role === "shadow" ? (theme.wordmarkShadow ?? theme.colors.shadow) : theme.colors[role];
      expect(await fill.text()).toContain(`fill="${color}"`);
    }

    expect(await stroke.text()).toContain(`stroke="${theme.colors.outline}"`);
    expect(await corner.text()).toContain(`fill="${theme.colors.shadow}"`);
  });
}
