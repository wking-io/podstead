import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { samples, saveResults } from "./browser-support";
import { summarize } from "./harness";
import type { Result } from "./harness";

declare global {
  interface Window {
    lineBoilBenchmark: {
      sketchControls: string;
      initializeSketchControls: () => void;
    };
  }
}

test("landing drawings prepare cached boil and water frames and reuse them during playback", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });

  const bundle = await build({
    entryPoints: ["sites/landing/src/sketch-controls.ts"],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "lineBoilBenchmark",
    platform: "browser",
  });

  const script = bundle.outputFiles.at(0);

  if (!script) {
    throw new Error("Sketch benchmark bundle missing.");
  }

  await page.route("**/__benchmark-sketch", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><html><body></body></html>" }),
  );
  await page.goto("/__benchmark-sketch");
  await page.addScriptTag({ content: script.text });
  await page.evaluate(() => {
    localStorage.removeItem("podstead:sketch");
    document.documentElement.style.setProperty("--theme-artwork", "#A60079");
    document.body.innerHTML = `<canvas class="agent-art"></canvas><button class="reaper-trigger"><span class="reaper-art"></span></button><div class="sink-art"></div><div class="cloud-art"></div>${window.lineBoilBenchmark.sketchControls}`;
    window.lineBoilBenchmark.initializeSketchControls();
  });
  const artwork = page.locator(".reaper-art");
  const sink = page.locator(".sink-art");
  const cloud = page.locator(".cloud-art");

  await expect(artwork).toHaveAttribute("data-boil-state", "playing");
  await expect(sink).toHaveAttribute("data-boil-state", "playing");
  await expect(artwork).toHaveAttribute("data-slash-state", "ready");
  const prepared: Array<number> = [];
  const cached: Array<number> = [];

  for (let index = 0; index < samples + 3; index++) {
    const before = Number(await artwork.getAttribute("data-rendered-frames"));
    const sinkBefore = Number(await sink.getAttribute("data-rendered-frames"));

    await expect(artwork).toHaveAttribute("data-slash-state", "ready");
    const slashBefore = Number(await artwork.getAttribute("data-slash-renders"));
    const cloudBefore = Number(await cloud.getAttribute("data-rendered-frames"));

    const started = await page.evaluate((iteration) => {
      const input = document.querySelector<HTMLInputElement>("#sketch-seed");

      if (!input) {
        throw new Error("Sketch seed input missing.");
      }

      const start = performance.now();

      input.value = `BENCH-${iteration}`;
      input.dispatchEvent(new Event("input", { bubbles: true }));

      return start;
    }, index);

    await expect(artwork).toHaveAttribute("data-seed", `BENCH-${index}`);
    await expect(sink).toHaveAttribute("data-seed", `BENCH-${index}`);
    await expect(artwork).toHaveAttribute("data-boil-state", "playing");
    await expect(sink).toHaveAttribute("data-boil-state", "playing");
    expect(Number(await artwork.getAttribute("data-rendered-frames")) - before).toBe(3);
    expect(Number(await sink.getAttribute("data-rendered-frames")) - sinkBefore).toBe(12);
    await expect(artwork).toHaveAttribute("data-slash-state", "ready");
    expect(Number(await artwork.getAttribute("data-slash-renders")) - slashBefore).toBe(16);
    expect(Number(await cloud.getAttribute("data-rendered-frames")) - cloudBefore).toBe(3);
    const elapsed = await page.evaluate((start) => performance.now() - start, started);

    const playback = await page.evaluate(() => {
      const toggle = document.querySelector<HTMLInputElement>("#sketch-boil-enabled");
      const drawings = [...document.querySelectorAll<HTMLElement>(".reaper-art, .sink-art")];

      if (!toggle || drawings.length !== 2) {
        throw new Error("Sketch playback controls missing.");
      }

      const start = performance.now();

      for (let repeat = 0; repeat < 10; repeat++) {
        toggle.checked = false;
        toggle.dispatchEvent(new Event("change", { bubbles: true }));
        toggle.checked = true;
        toggle.dispatchEvent(new Event("change", { bubbles: true }));
      }

      return {
        elapsed: (performance.now() - start) / 20,
        playing: drawings.every((art) => art.dataset.boilState === "playing"),
      };
    });

    expect(playback.playing).toBe(true);
    expect(Number(await artwork.getAttribute("data-rendered-frames")) - before).toBe(3);
    expect(Number(await sink.getAttribute("data-rendered-frames")) - sinkBefore).toBe(12);

    if (index >= 3) {
      prepared.push(elapsed);
      cached.push(playback.elapsed);
    }
  }

  const results: Array<Result> = [
    summarize("landing-sketch/building/four-drawings-water-and-scythe", prepared),
    summarize("landing-sketch/ready/cached-playback", cached, 20, "batch-average"),
  ];

  await saveResults("landing-sketch", results, page);
});
