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
    await expect(letter.last()).toHaveCSS("fill", hexToRgb(theme?.colors.outline));
    previous = current ?? "";
  }
});

test("clicking the cloud switches to the next theme without a reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".landing")).toHaveCSS("cursor", /\/themes\/original\/pencil-cursor\.svg"\) 6 27, crosshair$/);
  let navigations = 0;
  page.on("framenavigated", () => navigations++);
  const next = themes[1];
  await page.getByRole("button", { name: /Change the colour theme/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", next.id);
  await expect(page.locator("html")).toHaveCSS("background-color", hexToRgb(next.colors.background));
  await expect(page.locator(".sink-art")).toHaveCSS("background-color", hexToRgb(next.colors.artwork));
  await expect(page.locator('[data-node-id="2308:656"] path').first()).toHaveCSS("fill", hexToRgb(next.colors.face));
  expect(await page.evaluate(() => localStorage.getItem("podstead:theme"))).toBe(next.id);
  const cursor = await page.locator(".landing").evaluate((node) => getComputedStyle(node).cursor);
  expect(cursor).toContain(`/themes/${next.id}/pencil-cursor.svg`);
  await expect(page.locator(".cloud-trigger")).toHaveCSS("cursor", "pointer");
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

test("every theme paints the dark faces of the wordmark, button and icons in the stroke color", async ({ page }) => {
  await page.goto("/");
  const cloud = page.getByRole("button", { name: /Change the colour theme/ });

  for (const [index, theme] of themes.entries()) {
    if (index > 0) {
      await cloud.click();
    }

    await expect(page.locator("html")).toHaveAttribute("data-theme", theme.id);

    const paint = await page.evaluate(() => {
      const layers = [
        ...document.querySelectorAll(
          ":is(.wordmark-heading, #start-button) svg :is(path, rect, circle, ellipse, polygon, line, polyline)",
        ),
      ];

      const used = (property: "fill" | "stroke") =>
        [...new Set(layers.map((node) => getComputedStyle(node)[property]))].filter(
          (color) => color !== "none" && !color.endsWith(", 0)"),
        );

      return { fills: used("fill"), strokes: used("stroke") };
    });

    const { face, highlight, underside, outline } = theme.colors;

    expect(paint.strokes).toEqual([hexToRgb(outline)]);
    expect(paint.fills).toContain(hexToRgb(outline));
    expect(
      paint.fills.filter((color) => ![face, highlight, underside, outline, "#FFFFFF"].map(hexToRgb).includes(color)),
    ).toEqual([]);
  }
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
    const cursor = await request.get(`/themes/${theme.id}/pencil-cursor.svg`);
    const pencil = await cursor.text();
    expect(cursor.ok()).toBe(true);
    expect(pencil).not.toContain("var(");

    for (const role of ["face", "highlight", "underside", "outline", "artwork"] as const) {
      expect(pencil).toContain(`="${theme.colors[role]}"`);
    }

    const corner = await request.get(`/themes/${theme.id}/button-corner.svg`);

    for (const role of ["face", "highlight", "underside", "outline"] as const) {
      expect(await fill.text()).toContain(`fill="${theme.colors[role]}"`);
    }

    expect(await stroke.text()).toContain(`stroke="${theme.colors.outline}"`);
    expect(await corner.text()).toContain(`fill="${theme.colors.outline}"`);
  });
}
