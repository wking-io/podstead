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
    preparedFrameUrls: { created: Array<string>; revoked: Array<string> };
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

    for (const name of ["reaper", "sink", "cloud", "slash", "footerDivider"] as const) {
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

test("prepared masks stay visible on first use without another network request", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const requests = new Map<string, number>();
  let release: (() => void) | undefined;

  const held = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route("**/artwork/frames/*.png", async (route) => {
    const url = route.request().url();
    const count = (requests.get(url) ?? 0) + 1;
    requests.set(url, count);

    if (count > 1) {
      await held;
    }

    await route.continue();
  });

  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const art = page.locator(".sink-art");
    await expect(art).toHaveAttribute("data-boil-state", "playing");

    for (let frame = 0; frame < frames.sink.length; frame++) {
      await art.evaluate((node, index) => {
        const animation = node.getAnimations()[0];

        if (!animation) {
          throw new Error("The sink animation is missing.");
        }

        animation.pause();
        animation.currentTime = (index * 1000) / 12 + 1;
      }, frame);

      const screenshot = await art.screenshot({
        style: ".wordmark-heading { visibility: hidden; }",
      });

      const ink = await page.evaluate(async (base64) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");

        if (!context) {
          throw new Error("The drawing screenshot could not be read.");
        }

        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let count = 0;

        for (let index = 0; index < pixels.length; index += 4) {
          if (pixels[index] < 230 && pixels[index + 1] < 70 && pixels[index + 2] < 200) {
            count++;
          }
        }

        return count;
      }, screenshot.toString("base64"));

      expect(ink, `The sink must remain painted on first use of frame ${frame}`).toBeGreaterThan(
        1000,
      );
    }

    expect([...requests.values()].every((count) => count === 1)).toBe(true);
  } finally {
    release?.();
    await page.unrouteAll({ behavior: "wait" });
  }
});

test("image failure falls back to the original renderer", async ({ page }) => {
  const errors: Array<string> = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    window.preparedFrameUrls = { created: [], revoked: [] };
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      window.preparedFrameUrls.created.push(url);

      return url;
    };

    URL.revokeObjectURL = (url) => {
      window.preparedFrameUrls.revoked.push(url);
      revoke(url);
    };
  });
  await page.route(`**${frames.sink[0]}`, (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-artwork-preparation", "fallback");
  const urls = await page.evaluate(() => window.preparedFrameUrls);
  expect(urls.created.length).toBeGreaterThan(0);
  expect(new Set(urls.revoked)).toEqual(new Set(urls.created));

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
