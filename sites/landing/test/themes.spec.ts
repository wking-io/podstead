import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { themes } from "../src/themes";

test("Original remains the default until a theme is explicitly selected", async ({ page, browser }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
  await page.getByRole("combobox", { name: "Theme", exact: true }).selectOption("cobalt-club");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "cobalt-club");
  const returning = await browser.newContext({ storageState: await page.context().storageState() });
  const nextPage = await returning.newPage();
  await nextPage.goto(page.url());
  await expect(nextPage.locator("html")).toHaveAttribute("data-theme", "cobalt-club");
  await returning.close();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
});

test("the saved palette is applied before the application starts rendering", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("podstead:theme-choice", "cobalt-club");
  });
  await page.route(/\/src\/main\.ts(?:\?|$)|\/assets\/index-[^/]+\.js$/, (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "cobalt-club");
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(35, 66, 245)");
  await expect(page.locator("#app")).toBeEmpty();
});

for (const stored of ["removed-theme", "null", '{"id":"original"}']) {
  test(`invalid saved theme ${stored} recovers to Original`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("podstead:theme", value), stored);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
    expect(await page.evaluate(() => localStorage.getItem("podstead:theme"))).toBe("original");
  });
}

for (const method of ["getItem", "setItem"] as const) {
  test(`unavailable storage (${method}) keeps the Original page usable`, async ({ page }) => {
    await page.addInitScript((blockedMethod) => {
      localStorage.setItem("podstead:theme", "original");
      Object.defineProperty(Storage.prototype, blockedMethod, {
        value: () => {
          throw new Error("Storage unavailable");
        },
      });
    }, method);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
    await expect(page.getByRole("button", { name: "Get Started For Free" })).toBeVisible();
  });
}

for (const theme of themes) {
  test(`${theme.name} uses the exact palette throughout the artwork and feedback`, async ({
    page,
  }) => {
    await page.addInitScript((id) => localStorage.setItem("podstead:theme-choice", id), theme.id);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme.id);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      theme.colors.background,
    );
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
      "href",
      `/themes/${theme.id}/favicon.svg`,
    );

    const colors = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);

      return Object.fromEntries(
        ["background", "artwork", "face", "highlight", "underside", "shadow", "outline"].map(
          (role) => [role, style.getPropertyValue(`--theme-${role}`).trim()],
        ),
      );
    });

    expect(colors).toEqual(theme.colors);

    const fill = await page.request.get(`/themes/${theme.id}/p-fill.svg`);
    const stroke = await page.request.get(`/themes/${theme.id}/p-stroke.svg`);
    const corner = await page.request.get(`/themes/${theme.id}/button-corner.svg`);

    for (const role of ["face", "highlight", "underside", "shadow"] as const) {
      const color =
        role === "shadow" ? (theme.wordmarkShadow ?? theme.colors.shadow) : theme.colors[role];

      expect(await fill.text()).toContain(`fill="${color}"`);
    }

    expect(await stroke.text()).toContain(`stroke="${theme.colors.outline}"`);
    expect(await corner.text()).toContain(`fill="${theme.colors.shadow}"`);
    await page.getByRole("button", { name: "Get Started For Free" }).focus();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, "writeText", {
        value: () => Promise.reject(new Error("Clipboard permission denied")),
      });
    });
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
