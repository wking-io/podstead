import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import frames from "../src/generated/artwork-frames.json" with { type: "json" };
import type { artworkFrames, drawArtworkFrame } from "../src/artwork-frames";
import type { Page } from "@playwright/test";
import { defaultRecipe } from "../src/sketch-settings";
import type { createReaperSlash } from "../src/reaper-slash";

declare global {
  interface Window {
    preparedArtwork: {
      artworkFrames: typeof artworkFrames;
      drawArtworkFrame: typeof drawArtworkFrame;
    };
    slashHarness: { createReaperSlash: typeof createReaperSlash };
    finishPreviousFrames: () => void;
  }
}

test("superseded frame loading cannot replace the current slash cache", async ({ page }) => {
  const bundle = await build({
    entryPoints: ["src/reaper-slash.ts"],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "slashHarness",
    platform: "browser",
  });

  const script = bundle.outputFiles.at(0);

  if (!script) {
    throw new Error("Slash renderer bundle missing.");
  }

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.route("**/__slash-proof", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html><body><button class="reaper-trigger"><span class="reaper-art"></span></button></body></html>',
    }),
  );
  await page.goto("/__slash-proof");
  await page.addScriptTag({ content: script.text });
  await page.evaluate(
    ({ recipe, masks }) => {
      const art = document.querySelector<HTMLElement>(".reaper-art");
      const trigger = document.querySelector<HTMLButtonElement>(".reaper-trigger");

      if (!art || !trigger) {
        throw new Error("Slash fixture is missing.");
      }

      const controller = window.slashHarness.createReaperSlash(art, trigger);

      const previous = new Promise<ReadonlyArray<string>>((resolve) => {
        window.finishPreviousFrames = () => resolve(Array.from({ length: 16 }, () => "/stale.png"));
      });

      controller.update(recipe.settings, recipe.boil, previous);
      controller.update(
        { ...recipe.settings, seed: "CURRENT" },
        recipe.boil,
        Promise.resolve(masks),
      );
    },
    { recipe: defaultRecipe(), masks: frames.slash },
  );
  const art = page.locator(".reaper-art");
  await expect(art).toHaveAttribute("data-slash-state", "ready");
  await page.evaluate(() => window.finishPreviousFrames());
  await expect(art).toHaveAttribute("data-slash-state", "ready");
  await page.locator(".reaper-trigger").dispatchEvent("click");
  await expect(art).toHaveAttribute("data-slash-frames", "16");

  const mask = await art.evaluate(async (node) => {
    const animation = node.getAnimations()[0];
    animation.pause();
    animation.currentTime = 0;
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });

    return getComputedStyle(node).maskImage;
  });

  expect(mask).toContain("/artwork/frames/");
});

test("prepared images retain every original rendered pixel", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "The build renderer uses Chromium.");

  const bundle = await build({
    entryPoints: ["src/artwork-frames.ts"],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "preparedArtwork",
    platform: "browser",
  });

  const script = bundle.outputFiles.at(0);

  if (!script) {
    throw new Error("Artwork renderer bundle missing.");
  }

  await page.route("**/__frame-proof", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><html><body></body></html>" }),
  );
  await page.goto("/__frame-proof");
  await page.addScriptTag({ content: script.text });

  const differences = await page.evaluate(async (sources) => {
    const original = document.createElement("canvas");
    const decoded = document.createElement("canvas");
    const mismatches: Array<string> = [];

    for (const name of ["reaper", "sink", "cloud", "slash"] as const) {
      for (const [frame, src] of sources[name].entries()) {
        window.preparedArtwork.drawArtworkFrame(original, name, frame);
        const image = new Image();
        image.src = src;
        await image.decode();
        decoded.width = image.naturalWidth;
        decoded.height = image.naturalHeight;
        const context = decoded.getContext("2d");
        context?.drawImage(image, 0, 0);

        const expected = original
          .getContext("2d")
          ?.getImageData(0, 0, original.width, original.height).data;

        const actual = context?.getImageData(0, 0, decoded.width, decoded.height).data;

        if (
          !expected ||
          !actual ||
          original.width !== decoded.width ||
          original.height !== decoded.height ||
          expected.some((value, index) => value !== actual[index])
        ) {
          mismatches.push(`${name}/${frame}`);
        }
      }
    }

    return mismatches;
  }, frames);

  expect(differences).toEqual([]);
});

test("permanent artwork decodes all frames without rerendering them", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-artwork-preparation", "prepared");

  for (const [name, count] of [
    ["reaper", 3],
    ["sink", 12],
    ["cloud", 3],
  ] as const) {
    const art = page.locator(`.${name}-art`);
    await expect(art).toHaveAttribute("data-boil-frames", String(count));
    await expect(art).toHaveAttribute("data-rendered-frames", "0");
  }

  await expect(page.locator(".reaper-art")).toHaveAttribute("data-slash-frames", "16");
  await expect(page.locator(".reaper-art")).toHaveAttribute("data-slash-renders", "0");
});

test("image failure falls back to the original renderer", async ({ page }) => {
  const errors: Array<string> = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/artwork/frames/*.png", (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-artwork-preparation", "fallback");

  for (const name of ["reaper", "sink", "cloud"]) {
    const art = page.locator(`.${name}-art`);
    await expect(art).toHaveAttribute("data-boil-state", "reduced-motion");
    await expect(art).toHaveAttribute("data-boil-frames", "1");
    await expect(art).toHaveAttribute("data-rendered-frames", "1");
  }

  expect(errors).toEqual([]);
});

async function holdArtwork(page: Page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  let resume: (() => void) | undefined;

  const held = new Promise<void>((resolve) => {
    resume = resolve;
  });

  await page.route("**/artwork/frames/*.png", async (route) => {
    await held;
    await route.continue();
  });
  await page.route("**/__late-artwork", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html data-theme="original"><body><div id="app"></div></body></html>',
    }),
  );
  await page.goto("/__late-artwork");
  await page.addScriptTag({ type: "module", url: "/src/main.ts" });
  await expect(page.locator("html")).toHaveAttribute("data-artwork-preparation", "loading");

  return () => resume?.();
}

test("hover while images load plays one swing when preparation completes", async ({ page }) => {
  const resume = await holdArtwork(page);
  const art = page.locator(".reaper-art");
  await expect(art).toHaveAttribute("data-slash-state", "loading");
  await page.locator(".reaper-trigger").dispatchEvent("pointerenter", { pointerType: "mouse" });
  resume();
  await expect(art).toHaveAttribute("data-slash-count", "1");
  await expect(art).toHaveAttribute("data-slash-state", "ready");
  await expect(art).toHaveAttribute("data-slash-count", "1");
});

test("image completion while suspended waits for resume without replaying a hover", async ({
  page,
}) => {
  const resume = await holdArtwork(page);
  await page.locator(".reaper-trigger").dispatchEvent("pointerenter", { pointerType: "mouse" });
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
  resume();
  await expect(page.locator("html")).toHaveAttribute("data-artwork-preparation", "prepared");

  for (const name of ["reaper", "sink", "cloud"]) {
    const art = page.locator(`.${name}-art`);
    await expect(art).toHaveAttribute("data-boil-state", "hidden");
    await expect(art).toHaveAttribute("data-boil-frames", "0");
    expect(await art.evaluate((node) => node.getAnimations().length)).toBe(0);
  }

  await expect(page.locator(".reaper-art")).toHaveAttribute("data-slash-state", "hidden");
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow")));
  await expect(page.locator(".reaper-art")).toHaveAttribute("data-slash-state", "ready");
  expect(await page.locator(".reaper-art").getAttribute("data-slash-count")).toBeNull();

  for (const name of ["reaper", "sink", "cloud"]) {
    await expect(page.locator(`.${name}-art`)).toHaveAttribute("data-boil-state", "playing");
  }
});
