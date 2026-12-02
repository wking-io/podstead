import { expect, test } from "@playwright/test";
import { themes } from "../src/themes";

test("Original is permanent even when a previous browser theme was saved", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("podstead:theme-choice", "cobalt-club");
    localStorage.setItem("podstead:theme", "after-hours");
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(255, 78, 207)");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#FF4ECF");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "/themes/original/favicon.svg");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
});

test("the permanent palette is applied before the application starts rendering", async ({ page }) => {
  await page.route(/\/src\/main\.ts(?:\?|$)|\/assets\/index-[^/]+\.js$/, (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(255, 78, 207)");
  await expect(page.locator("#app")).toBeEmpty();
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
