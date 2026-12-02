import { chromium } from "playwright";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";

const browser = await chromium.launch({ headless: true, channel: "chrome" });

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
  });

  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/sink-refinements.html");
  await page.waitForSelector('[data-study="sink-d5"]');
  assert.equal(await page.locator("article").count(), 5);
  await page.evaluate(async () => {
    await Promise.all(
      [
        "sink-d1",
        "sink-d2",
        "sink-d3",
        "sink-d4",
        "sink-d5",
        "d-reference",
      ].map(async (id) => {
        const image = new Image();
        image.src = `/outputs/sink-refinements/${id}-black.png`;
        await image.decode();

        if (image.naturalWidth !== 900) {throw new Error("Missing study image");}
      }),
    );
  });

  for (const viewport of [
    { width: 1440, height: 1100 },
    { width: 390, height: 844 },
    { width: 320, height: 720 },
  ]) {
    await page.setViewportSize(viewport);

    for (const theme of ["paper", "pink"]) {
      await page.locator(`button[data-theme="${theme}"]`).click();
      assert.equal(
        await page
          .locator(`button[data-theme="${theme}"]`)
          .getAttribute("aria-pressed"),
        "true",
      );
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.screenshot({
        path: `outputs/sink-refinements/page-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
    }
  }

  await page.setViewportSize({ width: 1440, height: 1100 });

  for (const id of ["sink-d1", "sink-d2", "sink-d3", "sink-d4", "sink-d5"]) {
    const button = page.locator(`[data-study="${id}"]`);
    await button.click();
    assert.equal(
      await page.locator("dialog").evaluate((dialog) => dialog.open),
      true,
    );
    assert.equal(
      await page.locator("#detail-workbench").getAttribute("href"),
      `/?scene=${id}`,
    );

    if (id === "sink-d1")
      {await page.screenshot({
        path: "outputs/sink-refinements/detail-with-original-d.png",
      });}

    await page.keyboard.press("Escape");
    assert.equal(
      await button.evaluate((button) => document.activeElement === button),
      true,
    );
  }

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page
      .locator("article")
      .first()
      .getByRole("link", { name: "Transparent PNG ↓" })
      .click(),
  ]);

  assert.equal(download.suggestedFilename(), "sink-d1-transparent.png");
  const scenes = [];

  for (const id of ["sink-d1", "sink-d2", "sink-d3", "sink-d4", "sink-d5"]) {
    await page.goto(`http://127.0.0.1:4173/?scene=${id}`);
    await page.waitForFunction(
      (id) =>
        window.inkfield?.getState().scene === id &&
        window.inkfield?.getStats()?.marks > 0,
      id,
    );

    const state = await page.evaluate(() => ({
      recipe: window.inkfield.getState(),
      input: document.querySelector("#textureScale").value,
      accentHidden: document.querySelector(".accent-switch").hidden,
    }));

    assert.equal(state.recipe.settings.textureScale, 1.2);
    assert.equal(state.input, "1.2");
    assert.equal(state.accentHidden, true);
    scenes.push(state.recipe.scene);
  }

  assert.deepEqual(errors, []);
  await writeFile(
    "outputs/sink-refinements/browser-verification.json",
    JSON.stringify(
      {
        candidates: 5,
        viewportWidths: [1440, 390, 320],
        palettes: ["paper", "pink"],
        modalFocus: true,
        transparentDownload: true,
        workbenchScenes: scenes,
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    "Five refinements, two palettes, 1440/390/320 layouts, comparison dialogs, transparent download, and workbench presets passed.",
  );
} finally {
  await browser.close();
}
