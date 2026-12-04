import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
});

test("hover and keyboard focus change only the label, and confirmation expires in place", async ({
  page,
}) => {
  await page.clock.install();
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", { value: () => Promise.resolve() });
  });
  const button = page.locator("#start-button");
  const front = page.locator(".button-front");
  const bounds = await front.boundingBox();

  await expect(button).toHaveAccessibleName("Get Started For Free");
  await button.hover();
  await expect(button).toHaveAccessibleName("Copy setup prompt");
  expect(await front.boundingBox()).toEqual(bounds);
  await page.mouse.move(0, 0);
  await expect(button).toHaveAccessibleName("Get Started For Free");
  await button.focus();
  await expect(button).toHaveAccessibleName("Copy setup prompt");
  await page.keyboard.press("Enter");
  await expect(button).toHaveAccessibleName("Prompt copied");
  await expect(page.locator(".button-label-text")).toHaveText("Prompt copied");
  await expect(page.locator("#copy-status")).toHaveText("Prompt copied");
  await expect(page.locator("#copy-status")).toHaveClass("sr-only");
  await expect(page.locator("dialog[open], [popover]:popover-open")).toHaveCount(0);
  await expect(button).toBeFocused();
  await page.clock.fastForward(5000);
  await expect(button).toHaveAccessibleName("Copy setup prompt");
  await button.evaluate((element) => element.blur());
  await expect(button).toHaveAccessibleName("Get Started For Free");
});

test(
  "copies the real setup prompt directly with a reachable Markdown guide",
  { tag: "@smoke" },
  async ({ page, context, browserName }) => {
    test.skip(browserName !== "chromium", "Clipboard read permission is specific to Chromium.");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.locator("#start-button").click();
    await expect(page.locator("#start-button")).toHaveAccessibleName("Prompt copied");
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    const guide = await page.request.get("/setup.md");

    expect(prompt).toContain(new URL("/setup.md", page.url()).href);
    expect(prompt).toContain(
      "https://raw.githubusercontent.com/wking-io/podstead/main/sites/landing/public/setup.md",
    );
    expect(guide.ok()).toBe(true);
    expect(await guide.text()).toContain("# Set up Podstead");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  },
);

test("clipboard rejection falls back to direct selection copying and keeps focus", async ({
  page,
}) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", {
      value: () => Promise.reject(new Error("Unavailable")),
    });
    Object.defineProperty(document, "execCommand", {
      value: (command: string) => {
        const field = document.querySelector<HTMLTextAreaElement>("textarea:focus");

        if (command !== "copy" || !field) {
          return false;
        }

        document.documentElement.dataset.copiedPrompt = field.value.slice(
          field.selectionStart,
          field.selectionEnd,
        );

        return true;
      },
    });
  });
  const button = page.locator("#start-button");

  await button.focus();
  await page.keyboard.press("Enter");
  await expect(button).toHaveAccessibleName("Prompt copied");
  await expect(button).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute(
    "data-copied-prompt",
    /\/setup\.md[\s\S]*raw\.githubusercontent\.com\/wking-io\/podstead\/main\/sites\/landing\/public\/setup\.md/,
  );
  await expect(page.locator("dialog[open], body > textarea")).toHaveCount(0);
});

test("copy failure stays in the button and allows a successful retry", async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: () => Promise.reject(new Error("Unavailable")),
    });
    Object.defineProperty(document, "execCommand", { value: () => false });
  });
  const button = page.locator("#start-button");

  await button.click();
  await expect(button).toHaveAccessibleName("Copy failed — retry");
  await expect(button).not.toHaveAttribute("aria-busy");
  await expect(page.locator("dialog[open], body > textarea")).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", { value: () => Promise.resolve() });
  });
  await button.click();
  await expect(button).toHaveAccessibleName("Prompt copied");
});

test("copy requests are single-flight and suspended requests cannot complete a newer copy", async ({
  page,
}) => {
  await page.evaluate(() => {
    let calls = 0;
    Object.defineProperty(navigator.clipboard, "writeText", {
      value: () => {
        const call = ++calls;
        document.documentElement.dataset.copyCalls = String(calls);

        return new Promise<void>((resolve, reject) => {
          window.addEventListener(`finish-copy-${call}`, () => resolve(), { once: true });
          window.addEventListener(`fail-copy-${call}`, () => reject(new Error("Unavailable")), {
            once: true,
          });
        });
      },
    });
    Object.defineProperty(document, "execCommand", {
      value: () => {
        document.documentElement.dataset.fallbackCalled = "true";

        return false;
      },
    });
  });
  const button = page.locator("#start-button");

  await button.click();
  await button.click();
  await expect(button).toHaveAttribute("aria-busy", "true");
  await expect(page.locator("html")).toHaveAttribute("data-copy-calls", "1");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(button).not.toHaveAttribute("aria-busy");
  await button.click();
  await expect(page.locator("html")).toHaveAttribute("data-copy-calls", "2");
  await page.evaluate(() => window.dispatchEvent(new Event("fail-copy-1")));
  await expect(button).toHaveAttribute("aria-busy", "true");
  await expect(page.locator("html")).not.toHaveAttribute("data-fallback-called");
  await page.evaluate(() => window.dispatchEvent(new Event("finish-copy-2")));
  await expect(button).toHaveAccessibleName("Prompt copied");
  await expect(button).not.toHaveAttribute("aria-busy");
});

test("label moves upward inside an inset mask and interrupted hovering settles to one label", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const button = page.locator("#start-button");
  const label = page.locator(".button-label");

  await button.evaluate((element) =>
    element.addEventListener(
      "pointerenter",
      () => {
        for (const animation of element
          .querySelector(".button-label")
          ?.getAnimations({ subtree: true }) ?? []) {
          animation.pause();
          animation.currentTime = 80;
        }
      },
      { once: true },
    ),
  );
  await button.hover();
  const mask = await label.boundingBox();
  const face = await page.locator(".button-face").boundingBox();
  const leaving = await label.locator("span").nth(0).boundingBox();
  const entering = await label.locator("span").nth(1).boundingBox();

  if (!mask || !face || !leaving || !entering) {
    throw new Error("Button animation did not render.");
  }

  await expect(label).toHaveCSS("overflow", "hidden");
  expect(mask.y).toBeGreaterThan(face.y + 8);
  expect(mask.y + mask.height).toBeLessThan(face.y + face.height - 8);
  expect(leaving.y).toBeLessThan(mask.y);
  expect(entering.y).toBeGreaterThan(mask.y);

  for (let index = 0; index < 4; index++) {
    await page.mouse.move(0, 0);
    await button.hover();
  }

  await expect(label.locator("span")).toHaveCount(1);
  await expect(label).toHaveText("Copy setup prompt");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.move(0, 0);
  await expect(label.locator("span")).toHaveCount(1);
  await expect(label).toHaveText("Get Started For Free");
  expect(await label.evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(
    0,
  );
});
