import { expect, test } from "@playwright/test";

test(
  "footer stays below the fold with a live year and hover or focus labels",
  { tag: "@smoke" },
  async ({ page, browserName }) => {
    await page.clock.setFixedTime("2031-06-15T12:00:00Z");
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    await expect(footer).not.toBeInViewport();
    await expect(footer).toContainText("Podstead © 2031");
    const source = page.getByRole("link", { name: "Source on GitHub" });
    const docs = page.getByRole("link", { name: "Docs", exact: true });
    await expect(source).toHaveAttribute("href", "https://github.com/wking-io/podstead");
    await expect(docs).toHaveAttribute("href", "https://podstead.wking.dev/docs/");

    await expect(source).not.toBeInViewport();
    await expect(docs).not.toBeInViewport();
    await footer.scrollIntoViewIfNeeded();
    await expect(footer).toBeInViewport();

    await expect(footer.getByRole("link").first()).toHaveAccessibleName("Docs");

    const label = docs.locator(".resource-label");
    await expect(label).toHaveCSS("opacity", "0");
    await docs.hover();
    await expect(label).toHaveCSS("opacity", "1");
    const iconBounds = await docs.locator(".resource-icon").boundingBox();
    const labelBounds = await label.boundingBox();

    if (!iconBounds || !labelBounds) {
      throw new Error("Resource icon or label missing");
    }

    expect(labelBounds.x + labelBounds.width).toBeLessThan(iconBounds.x);
    expect(labelBounds.y + labelBounds.height / 2).toBeCloseTo(
      iconBounds.y + iconBounds.height / 2,
      1,
    );
    await page.mouse.move(0, 0);
    await expect(label).toHaveCSS("opacity", "0");
    await source.hover();
    await expect(source.locator(".resource-label")).toBeHidden();
    await page.mouse.move(0, 0);

    await source.focus();
    await page.keyboard.press(browserName === "webkit" ? "Alt+Shift+Tab" : "Shift+Tab");
    await expect(docs).toBeFocused();
    await expect(page.locator(".docs-label")).toHaveCSS("opacity", "1");
    await expect(page.locator(".source-label")).toBeHidden();
    await expect(page.locator(".resource-links")).toHaveCSS("position", "static");
    await page.route("https://podstead.wking.dev/docs/", (route) =>
      route.fulfill({ body: "Docs destination" }),
    );
    await docs.click();
    await expect(page).toHaveURL("https://podstead.wking.dev/docs/");
  },
);

test("the pointer moves directly from Docs to GitHub across the footer", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Podstead resources" });
  await nav.scrollIntoViewIfNeeded();

  const targets = await nav.evaluate((node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    const y = top + height / 2;

    const links = Array.from({ length: Math.floor(width) }, (_, index) =>
      document.elementFromPoint(left + index + 0.5, y)?.closest("a")?.getAttribute("aria-label"),
    );

    return [...new Set(links)];
  });

  expect(targets).toEqual(["Docs", "Source on GitHub"]);
});

test("icons and labels share prepared textured frames, theme ink and reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");

  for (const selector of [
    ".github-icon",
    ".docs-icon",
    ".source-label",
    ".docs-label",
    ".footer-divider",
  ]) {
    const art = page.locator(selector);
    await expect(art).toHaveAttribute("data-boil-state", "playing");
    await expect(art).toHaveAttribute("data-boil-frames", "3");
    await expect(art).toHaveAttribute("data-rendered-frames", "0");
    await expect(art).toHaveCSS("background-color", "rgb(166, 0, 121)");
  }

  const lettering = page.locator(".footer-lettering");
  await expect(lettering).toHaveAttribute("data-boil-state", "playing");
  await expect(lettering).toHaveAttribute("data-boil-frames", "3");
  await expect(lettering).toHaveAttribute("data-rendered-frames", "3");
  await expect(lettering).toHaveCSS("background-color", "rgb(166, 0, 121)");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(lettering).toHaveAttribute("data-boil-state", "reduced-motion");
  await expect(page.locator(".footer-divider")).toHaveAttribute(
    "data-boil-state",
    "reduced-motion",
  );
  await expect(page.locator(".github-icon")).toHaveAttribute("data-boil-state", "reduced-motion");
  await page.evaluate(() => document.documentElement.style.setProperty("--sketch-ink", "#38409c"));
  await expect(page.locator(".github-icon")).toHaveCSS("background-color", "rgb(56, 64, 156)");
  await expect(page.locator(".docs-label")).toHaveCSS("background-color", "rgb(56, 64, 156)");
  await expect(lettering).toHaveCSS("background-color", "rgb(56, 64, 156)");
  await expect(page.locator(".footer-divider")).toHaveCSS("background-color", "rgb(56, 64, 156)");
});

test("copyright redraws the displayed year without a new site build", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.setFixedTime("2026-06-15T12:00:00Z");
  await page.goto("/");
  const lettering = page.locator(".footer-lettering");
  await expect(lettering).toHaveAttribute("data-boil-frames", "3");
  const original = await lettering.evaluate((node) => node.style.maskImage);
  await page.clock.setFixedTime("2031-06-15T12:00:00Z");
  await page.reload();
  await expect(lettering).toHaveAttribute("data-boil-frames", "3");
  const updated = await lettering.evaluate((node) => node.style.maskImage);
  expect(updated).not.toBe(original);
  await expect(page.locator(".footer-copyright")).toHaveText("Podstead © 2031");
});
