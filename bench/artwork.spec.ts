import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { samples, saveResults } from "./browser-support";
import { summarize } from "./harness";
import type { Result } from "./harness";
import type {
  fontReady,
  renderArtwork,
  exportArtwork,
  encodeArtwork,
  lastExport,
  mountExportButton,
} from "./artwork-browser";

declare global {
  interface Window {
    artworkBenchmark: {
      fontReady: typeof fontReady;
      renderArtwork: typeof renderArtwork;
      exportArtwork: typeof exportArtwork;
      encodeArtwork: typeof encodeArtwork;
      lastExport: typeof lastExport;
      mountExportButton: typeof mountExportButton;
    };
  }
}

test("artwork font readiness, canvas rendering and PNG export", async ({ page }) => {
  test.setTimeout(60_000);

  const bundle = await build({
    entryPoints: ["bench/artwork-browser.ts"],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "artworkBenchmark",
    platform: "browser",
  });

  const script = bundle.outputFiles.at(0);
  expect(script).toBeDefined();

  if (!script) {
    throw new Error("Artwork benchmark bundle missing.");
  }

  await page.route("**/__benchmark-font.woff2", async (route) =>
    route.fulfill({
      contentType: "font/woff2",
      body: await readFile("node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2"),
    }),
  );
  await page.route("**/__benchmark-artwork", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><html><body></body></html>" }),
  );
  await page.goto("/__benchmark-artwork");
  await page.route("**/__benchmark-artwork.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: script.text }),
  );
  await page.addScriptTag({ url: "/__benchmark-artwork.js" });
  const results: Array<Result> = [];
  const fontTimes: Array<number> = [];

  for (let i = 0; i < samples + 3; i++) {
    const value = await page.evaluate(() => window.artworkBenchmark.fontReady());
    expect(value.completed).toBe(value.iterations);

    if (i >= 3) {
      fontTimes.push(value.elapsed);
    }
  }

  results.push(summarize("artwork-font/ready/font-loaded", fontTimes, 10_000, "batch-average"));

  for (const width of [390, 1200, 2400]) {
    for (const empty of [false, true]) {
      const times: Array<number> = [];

      for (let i = 0; i < samples + 3; i++) {
        const value = await page.evaluate(
          ({ width, empty }) => window.artworkBenchmark.renderArtwork(width, empty),
          { width, empty },
        );

        expect(value.width).toBe(width);
        expect(value.height).toBe(Math.round(width / 2));

        if (i >= 3) {
          times.push(value.elapsed);
        }
      }

      results.push(summarize(`artwork-preview/${empty ? "empty" : "ready"}/${width}`, times));
    }
  }

  const encodings: Array<number> = [];

  for (let i = 0; i < samples + 3; i++) {
    const result = await page.evaluate(() => window.artworkBenchmark.encodeArtwork(1200));
    expect(result.size).toBeGreaterThan(0);
    expect(result.type).toBe("image/png");
    expect(result.signature).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);

    if (i >= 3) {
      encodings.push(result.elapsed);
    }
  }

  results.push(summarize("artwork-export/ready/png-1200", encodings));
  // Validate delivery once; repeated downloads are browser-throttled, not app work.
  await page.evaluate(() => window.artworkBenchmark.mountExportButton());
  const download = page.waitForEvent("download", { timeout: 10_000 });
  await page.getByRole("button", { name: "Export benchmark PNG", exact: true }).click();
  await page.evaluate(() => window.artworkBenchmark.lastExport);
  expect((await download).suggestedFilename()).toBe("benchmark-elastic.png");
  await saveResults("artwork", results, page);
});
