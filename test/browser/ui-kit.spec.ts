import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { build } from "esbuild";

const galleryOrigin = "http://ui-kit.localhost";

const knownKumoWarningContrastGap = ".text-kumo-warning";

const bundle = build({
  entryPoints: ["test/browser/ui-kit/gallery.tsx", "packages/ui/src/style.css"],
  bundle: true,
  write: false,
  outdir: "gallery",
  format: "esm",
  jsx: "automatic",
  loader: { ".woff2": "dataurl", ".woff": "dataurl", ".ttf": "dataurl", ".svg": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "error",
});

const asset = async (extension: string) => {
  const file = (await bundle).outputFiles.find((output) => output.path.endsWith(extension));

  if (!file) {
    throw new Error(`The gallery build has no ${extension} output.`);
  }

  return file.text;
};

const html =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>UI kit</title><link rel="stylesheet" href="/gallery.css"></head><body><div id="root"></div><script type="module" src="/gallery.js"></script></body></html>';

async function mountGallery(page: Page, extraCss = "") {
  await page.route(`${galleryOrigin}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());

    if (pathname === "/gallery.js") {
      return route.fulfill({ contentType: "text/javascript", body: await asset(".js") });
    }

    if (pathname === "/gallery.css") {
      return route.fulfill({ contentType: "text/css", body: `${await asset(".css")}${extraCss}` });
    }

    return route.fulfill({ contentType: "text/html", body: html });
  });
  await page.goto(`${galleryOrigin}/`);
  await expect(page.getByRole("heading", { name: "UI kit gallery", level: 1 })).toBeVisible();
}

for (const width of [320, 1280]) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`UI kit components at ${width}px in ${colorScheme} mode pass axe and fit the screen`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width, height: 900 });
      await mountGallery(page);
      await expect(page.getByLabel("Episode title")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-mode", colorScheme);

      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .exclude(knownKumoWarningContrastGap)
        .analyze();

      expect(result.violations.map((violation) => violation.id)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: testInfo.outputPath(`ui-kit-${width}-${colorScheme}.png`),
        fullPage: true,
      });
    });
  }
}

test("UI kit fields stay usable at 200 percent text size", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountGallery(page, "\nhtml{font-size:200%}");
  await page.getByLabel("Episode title").fill("Edited title");
  await expect(page.getByLabel("Episode title")).toHaveValue("Edited title");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
