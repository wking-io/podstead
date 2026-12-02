import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { layoutDocument } from "../src/layout-settings";

async function box(locator: Locator) {
  const bounds = await locator.boundingBox();

  if (!bounds) {
    throw new Error("Drawing control is not visible");
  }

  return bounds;
}

async function openEditor(page: Page) {
  await page.locator("#layout-controls summary").click();
  await expect(page.locator(".layout-toolbar")).toBeVisible();
  await expect(page.locator(".design-controls")).toBeHidden();
  await expect(page.locator("#layout-copy")).toBeFocused();
  await expect(page.locator(".layout-toolbar button")).toHaveText(["Copy for agent", "Close"]);
}

async function drag(page: Page, locator: Locator, dx: number, dy: number) {
  const start = await box(locator);
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 + dx, start.y + start.height / 2 + dy, { steps: 8 });
  await page.mouse.up();
}

async function savedLayout(page: Page) {
  const stored = await page.evaluate(() => localStorage.getItem("podstead:artwork-layout") ?? "null");

  return layoutDocument.parse(JSON.parse(stored));
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".cloud-art")).toHaveAttribute("data-boil-state", "reduced-motion");
  await expect(page.locator(".agent-art")).toHaveAttribute("data-ready", "true");
});

test("all drawings drag, resize and rotate with only copy and close visible", async ({ page }) => {
  const heading = await box(page.locator(".wordmark-heading"));
  const counts = await page.locator(".cloud-art,.sink-art,.reaper-art").evaluateAll(nodes => nodes.map(node => node.getAttribute("data-rendered-frames")));
  await openEditor(page);

  for (const id of ["agent", "sink", "reaper", "cloud"]) {
    const art = page.locator(`.${id}-art`);
    const before = await box(art);
    await drag(page, page.locator(`[data-artwork="${id}"]`), -25, 18);
    const after = await box(art);
    expect(after.x - before.x).toBeCloseTo(-25, 0);
    expect(after.y - before.y).toBeCloseTo(18, 0);
  }

  const frame = page.locator('[data-artwork="cloud"]');
  await frame.locator(".layout-rotate").focus();
  await page.keyboard.press("Shift+ArrowRight");
  const before = await box(frame);
  await drag(page, frame.locator(".layout-se"), -20, -30);
  const after = await box(frame);
  expect(after.width).toBeLessThan(before.width);
  expect(after.width / after.height).toBeCloseTo(before.width / before.height, 2);
  await drag(page, frame.locator(".layout-rotate"), -40, 20);
  const rotation = await page.locator(".cloud-art").evaluate(node => node.getAttribute("style"));
  expect(rotation).not.toContain("--art-rotation: 10deg");
  expect(await box(page.locator(".wordmark-heading"))).toEqual(heading);
  expect(await page.locator(".cloud-art,.sink-art,.reaper-art").evaluateAll(nodes => nodes.map(node => node.getAttribute("data-rendered-frames")))).toEqual(counts);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".layout-overlay")).toBeHidden();
  await expect(page.locator("#layout-controls summary")).toBeFocused();
});

test("Escape and pointer cancellation restore the gesture", async ({ page }) => {
  await openEditor(page);
  const frame = page.locator('[data-artwork="cloud"]');
  const start = await box(frame);
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y + 40);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await box(frame)).toEqual(start);
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y + 40);
  await frame.dispatchEvent("pointercancel", { pointerId: 999 });
  expect(await box(frame)).not.toEqual(start);
  await frame.evaluate(node => {
    const pointerId = [0, 1, 2, 3, 4].find(id => node.hasPointerCapture(id));

    if (pointerId === undefined) {
      throw new Error("Expected an active pointer capture");
    }

    node.dispatchEvent(new PointerEvent("pointercancel", { pointerId, bubbles: true }));
  });
  await page.mouse.up();
  expect(await box(frame)).toEqual(start);
});

test("close saves independent desktop and mobile placements", async ({ page }) => {
  await openEditor(page);
  await page.locator('[data-artwork="cloud"] .layout-rotate').focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  expect((await savedLayout(page)).profiles.desktop?.drawings.cloud.rotation).toBe(10);
  await page.reload();
  await openEditor(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".cloud-art")).toHaveCSS("--art-rotation", "0deg");
  await page.locator('[data-artwork="cloud"] .layout-rotate').focus();
  await page.keyboard.press("ArrowLeft");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  const saved = await savedLayout(page);
  expect(saved.profiles.mobile?.drawings.cloud.rotation).toBe(-1);
  expect(saved.profiles.desktop?.drawings.cloud.rotation).toBe(10);
  await page.setViewportSize({ width: 1512, height: 982 });
  await expect(page.locator(".cloud-art")).toHaveCSS("--art-rotation", "10deg");
});

test("copy fallback works while panels are hidden and preserves the full handoff", async ({ page }) => {
  await openEditor(page);
  await page.locator('[data-artwork="cloud"] .layout-rotate').focus();
  await page.keyboard.press("ArrowRight");
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, "writeText", { value: () => Promise.reject(new Error("Unavailable")) }));
  await page.locator("#layout-copy").click();
  await expect(page.locator("#layout-copy-dialog")).toBeVisible();
  const text = await page.locator("#layout-copy-text").inputValue();
  expect(text).toContain('"rotation": 1');
  expect(text).toContain('"sketch"');
  expect(text).toContain('"theme": "original"');
  expect(text).toContain("Make this Podstead design permanent");
  expect((await savedLayout(page)).profiles.desktop?.drawings.cloud.rotation).toBe(1);
  await expect(page.locator("#layout-copy-text")).toBeFocused();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.locator("#layout-copy")).toBeFocused();
});

test("copy is single-flight and detects edits during the clipboard request", async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => {
    let calls = 0;
    Object.defineProperty(navigator.clipboard, "writeText", { value: () => {
      document.documentElement.dataset.layoutCopyCalls = String(++calls);

      return new Promise<void>(resolve => { window.addEventListener("finish-layout-copy", () => resolve(), { once: true }); });
    } });
  });
  await page.evaluate(() => { const button = document.querySelector<HTMLButtonElement>("#layout-copy"); button?.click(); button?.click(); });
  await expect(page.locator("html")).toHaveAttribute("data-layout-copy-calls", "1");
  await page.locator('[data-artwork="cloud"]').focus();
  await page.keyboard.press("ArrowLeft");
  await page.evaluate(() => window.dispatchEvent(new Event("finish-layout-copy")));
  await expect(page.locator("#layout-copy")).toHaveText("Copy latest");
  await expect(page.locator("#layout-copy")).toBeEnabled();
});

test("closing during clipboard work cannot reopen the dialog or change a new session", async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, "writeText", { value: () => new Promise<void>((resolve, reject) => {
    window.addEventListener("fail-layout-copy", () => reject(new Error("Unavailable")), { once: true });
  }) }));
  await page.locator("#layout-copy").click();
  await expect(page.locator("#layout-copy")).toBeDisabled();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await openEditor(page);
  await page.evaluate(() => window.dispatchEvent(new Event("fail-layout-copy")));
  await expect(page.locator("#layout-copy-dialog")).toBeHidden();
  await expect(page.locator("#layout-copy")).toBeEnabled();
  await expect(page.locator("#layout-copy")).toHaveText("Copy for agent");
});

for (const width of [320, 390, 1512]) {
  test(`the two buttons clear all drawings and remain accessible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openEditor(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    const toolbar = await box(page.locator(".layout-toolbar"));

    for (const frame of await page.locator(".layout-frame").all()) {
      const art = await box(frame);

      const overlap = toolbar.x < art.x + art.width && toolbar.x + toolbar.width > art.x
        && toolbar.y < art.y + art.height && toolbar.y + toolbar.height > art.y;

      expect(overlap).toBe(false);
    }
  });
}
