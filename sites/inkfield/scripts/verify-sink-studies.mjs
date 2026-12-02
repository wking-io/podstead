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
  await page.goto("http://127.0.0.1:4173/sink-studies.html");
  await page.waitForSelector('[data-study="sink-d"]');
  assert.equal(await page.locator("article").count(), 4);
  await page.evaluate(async () => {
    await Promise.all(
      ["sink-a", "sink-b", "sink-c", "sink-d", "reaper-reference"].map(
        async (id) => {
          const image = new Image();
          image.src = `/outputs/sink-studies/${id}-black.png`;
          await image.decode();

          if (image.naturalWidth !== 900)
            {throw new Error("Missing study image");}
        },
      ),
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
        path: `outputs/sink-studies/page-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
    }
  }

  await page.setViewportSize({ width: 1440, height: 1100 });

  for (const id of ["sink-a", "sink-b", "sink-c", "sink-d"]) {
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

    if (id === "sink-a")
      {await page.screenshot({
        path: "outputs/sink-studies/detail-with-reaper.png",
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

  assert.equal(download.suggestedFilename(), "sink-a-transparent.png");
  const scenes = [];

  for (const id of ["sink-a", "sink-b", "sink-c", "sink-d"]) {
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
    "outputs/sink-studies/browser-verification.json",
    JSON.stringify(
      {
        candidates: 4,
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
    "Four studies, two palettes, 1440/390/320 layouts, comparison dialogs, transparent download, and workbench presets passed.",
  );
} finally {
  await browser.close();
}
