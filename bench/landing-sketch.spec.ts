import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { samples, saveResults } from "./browser-support";
import { summarize } from "./harness";
import type { Result } from "./harness";
import { readFile, readdir } from "node:fs/promises";

declare global {
  interface Window {
    lineBoilBenchmark: {
      initializeArtworkPlayback: () => void;
    };
  }
}

test("permanent drawings prepare their caches and reuse them after page suspension", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });

  const bundle = await build({
    entryPoints: ["sites/landing/src/artwork-playback.ts"],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "lineBoilBenchmark",
    platform: "browser",
  });

  const script = bundle.outputFiles.at(0);

  if (!script) {
    throw new Error("Artwork benchmark bundle missing.");
  }

  await page.route("**/__benchmark-sketch", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><html><body></body></html>" }),
  );

  for (const filename of await readdir("sites/landing/public/artwork/frames")) {
    const path = `/artwork/frames/${filename}`;
    const body = await readFile(`sites/landing/public${path}`);
    await page.route(`**${path}`, (route) => route.fulfill({ contentType: "image/png", body }));
  }

  const prepared: Array<number> = [];
  const cached: Array<number> = [];

  for (let index = 0; index < samples + 3; index++) {
    await page.goto("/__benchmark-sketch");
    await page.addScriptTag({ content: script.text });

    const started = await page.evaluate(() => {
      document.documentElement.style.setProperty("--theme-artwork", "#A60079");
      document.body.innerHTML =
        '<span class="github-icon"></span><span class="docs-icon"></span><span class="source-label"></span><span class="docs-label"></span><span class="footer-divider"></span><span data-footer-year></span><span class="footer-lettering"></span><canvas class="agent-art"></canvas><button class="reaper-trigger"><span class="reaper-art"></span></button><div class="sink-art"></div><div class="cloud-art"></div>';
      const start = performance.now();
      window.lineBoilBenchmark.initializeArtworkPlayback();

      return start;
    });

    for (const [drawing, frames] of [
      ["github", 3],
      ["docs", 3],
      ["sourceLabel", 3],
      ["docsLabel", 3],
      ["footerDivider", 3],
      ["reaper", 3],
      ["sink", 12],
      ["cloud", 3],
    ] as const) {
      const selectors = {
        github: ".github-icon",
        docs: ".docs-icon",
        sourceLabel: ".source-label",
        docsLabel: ".docs-label",
        footerDivider: ".footer-divider",
        reaper: ".reaper-art",
        sink: ".sink-art",
        cloud: ".cloud-art",
      };

      const art = page.locator(selectors[drawing]);
      await expect(art).toHaveAttribute("data-boil-state", "playing");
      await expect(art).toHaveAttribute("data-boil-frames", String(frames));
      await expect(art).toHaveAttribute("data-rendered-frames", "0");
    }

    await expect(page.locator(".footer-lettering")).toHaveAttribute("data-boil-state", "playing");
    await expect(page.locator(".footer-lettering")).toHaveAttribute("data-boil-frames", "3");
    await expect(page.locator(".footer-lettering")).toHaveAttribute("data-rendered-frames", "3");
    await expect(page.locator(".agent-art")).toHaveAttribute("data-ready", "true");
    await expect(page.locator(".reaper-art")).toHaveAttribute("data-slash-state", "ready");
    await expect(page.locator(".reaper-art")).toHaveAttribute("data-slash-frames", "16");
    await expect(page.locator("html")).toHaveAttribute("data-artwork-preparation", "prepared");
    const elapsed = await page.evaluate((start) => performance.now() - start, started);

    const playback = await page.evaluate(() => {
      const drawings = [
        ...document.querySelectorAll<HTMLElement>(
          ".reaper-art, .sink-art, .cloud-art, .footer-divider, .footer-lettering",
        ),
      ];

      const before = drawings.map((art) => art.dataset.renderedFrames);
      const start = performance.now();

      for (let repeat = 0; repeat < 10; repeat++) {
        window.dispatchEvent(new PageTransitionEvent("pagehide"));
        window.dispatchEvent(new PageTransitionEvent("pageshow"));
      }

      return {
        elapsed: (performance.now() - start) / 20,
        playing: drawings.every((art) => art.dataset.boilState === "playing"),
        reused: drawings.every((art, i) => art.dataset.renderedFrames === before[i]),
      };
    });

    expect(playback.playing).toBe(true);
    expect(playback.reused).toBe(true);

    if (index >= 3) {
      prepared.push(elapsed);
      cached.push(playback.elapsed);
    }
  }

  const results: Array<Result> = [
    summarize("landing-artwork/building/drawings-navigation-footer", prepared),
    summarize("landing-artwork/ready/suspend-resume", cached, 20, "batch-average"),
  ];

  await saveResults("landing-artwork", results, page);
});
