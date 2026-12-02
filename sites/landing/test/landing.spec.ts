import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
});

test("matches the Figma frame geometry and uses its local asset layers", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });

  const heading = await page.locator(".wordmark").boundingBox();
  const button = await page.locator("#start-button").boundingBox();

  expect(heading).not.toBeNull();
  expect(button).not.toBeNull();

  if (!heading || !button) {
    throw new Error("The landing artwork did not render.");
  }

  expect(heading.x).toBeCloseTo(316, 0);
  expect(heading.y).toBeCloseTo(327, 0);
  expect(heading.width).toBeCloseTo(879, 0);
  expect(heading.height).toBeCloseTo(272, 0);
  expect(button.x).toBeCloseTo(548, 0);
  expect(button.y).toBeCloseTo(736, 0);
  expect(button.width).toBe(389);
  expect(button.height).toBe(71);
  await expect(page.locator(".wordmark image")).toHaveCount(16);
  await expect(page.locator(".button-art img")).toHaveCount(4);

  const paths = await page.evaluate(() => {
    const images = Array.from(
      document.querySelectorAll<HTMLImageElement>(".button-art img"),
      (image) => new URL(image.src).pathname,
    );

    const layers = Array.from(
      document.querySelectorAll<SVGImageElement>(".wordmark image"),
      (image) => image.href.baseVal,
    );

    return [...images, ...layers, "/figma/agent-4-mask.svg"];
  });

  expect(new Set(paths).size).toBe(21);

  for (const path of paths) {
    expect(path).toMatch(/^\/(themes\/original|figma)\/.*\.svg$/);

    const response = await page.request.get(path);

    expect(response.ok()).toBe(true);
    expect(Number(response.headers()["content-length"])).toBeGreaterThan(100);
  }

  await expect(page.locator(".agent-mask")).toHaveCSS("mask-image", /agent-4-mask.svg/);
  await expect(page.locator("audio")).toHaveCount(0);
});

test("copies the setup prompt and a reachable Markdown guide", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Clipboard permission API is specific to Chromium.");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Get Started For Free" }).click();
  await expect(page.locator("#copy-status")).toContainText("Prompt copied");

  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  const guide = await page.request.get("/setup.md");

  expect(prompt).toContain(`Follow the documentation at ${new URL("/setup.md", page.url()).href}`);
  expect(guide.ok()).toBe(true);
  expect(await guide.text()).toContain("Codex, Claude Code, Gemini CLI");
});

test("clipboard rejection opens an accessible manual-copy fallback", async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", {
      value: () => Promise.reject(new Error("Clipboard permission denied")),
    });
  });

  const button = page.getByRole("button", { name: "Get Started For Free" });

  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Setup prompt" })).toHaveValue(
    /Follow the documentation at.*setup.md/,
  );
  await expect(page.getByRole("textbox", { name: "Setup prompt" })).toBeFocused();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(button).toBeFocused();
  await button.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(button).toBeFocused();
});

test("repeated activation while copying starts one clipboard request", async ({ page }) => {
  await page.evaluate(() => {
    let calls = 0;
    Object.defineProperty(navigator.clipboard, "writeText", {
      value: () => {
        calls++;
        document.documentElement.dataset.copyCalls = String(calls);

        return new Promise<void>((resolve) => {
          window.addEventListener("finish-copy", () => resolve(), {
            once: true,
          });
        });
      },
    });
  });

  const button = page.getByRole("button", { name: "Get Started For Free" });

  await button.click();
  await expect(button).toHaveAttribute("aria-busy", "true");
  await button.click();
  await expect(page.locator("html")).toHaveAttribute("data-copy-calls", "1");
  await page.evaluate(() => {
    window.dispatchEvent(new Event("finish-copy"));
  });
  await expect(page.locator("#copy-status")).toContainText("Prompt copied");
  await expect(button).not.toHaveAttribute("aria-busy");
});

for (const width of [320, 390, 1512]) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`responsive, accessible layout at ${width}px in ${colorScheme} mode`, async ({ page }) => {
      await page.setViewportSize({ width, height: 982 });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await expect(page.getByRole("heading", { name: "Podstead", level: 1 })).toBeAttached();
      await expect(page.getByRole("button", { name: "Get Started For Free" })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      ).toBe(false);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

      const bounds = await page.locator("#start-button").boundingBox();

      expect(bounds?.height).toBeGreaterThanOrEqual(44);
    });
  }
}
