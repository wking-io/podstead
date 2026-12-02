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
  await page.goto("http://127.0.0.1:4173/agent-studies.html");
  await page.waitForSelector('[data-study="agent-d"]');
  assert.equal(await page.locator("article").count(), 6);
  await page.evaluate(async () => {
    await Promise.all(
      ["agent-a", "agent-b", "agent-c", "agent-d", "agent-e", "agent-f"].map(
        async (id) => {
          const image = new Image();
          image.src = `/outputs/agent-studies/${id}-black.png`;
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
        path: `outputs/agent-studies/page-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
    }
  }

  await page.setViewportSize({ width: 1440, height: 1100 });

  for (const id of [
    "agent-a",
    "agent-b",
    "agent-c",
    "agent-d",
    "agent-e",
    "agent-f",
  ]) {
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

    if (id === "agent-a")
      {await page.screenshot({
        path: "outputs/agent-studies/detail-with-reaper.png",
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

  assert.equal(download.suggestedFilename(), "agent-a-transparent.png");
  const scenes = [];

  for (const id of [
    "agent-a",
    "agent-b",
    "agent-c",
    "agent-d",
    "agent-e",
    "agent-f",
  ]) {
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

    assert.equal(state.recipe.settings.textureScale, 2.4);
    assert.equal(state.input, "2.4");
    assert.equal(state.accentHidden, true);

    const before = await page
      .locator("#artwork")
      .evaluate((canvas) => canvas.toDataURL());

    await page.locator("#grain").fill("0.5");
    await page.locator("#grain").dispatchEvent("input");
    await page.waitForFunction(
      (before) => document.querySelector("#artwork").toDataURL() !== before,
      before,
    );
    scenes.push(state.recipe.scene);
  }

  assert.deepEqual(errors, []);
  await writeFile(
    "outputs/agent-studies/browser-verification.json",
    JSON.stringify(
      {
        candidates: 6,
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
    "Six studies, two palettes, 1440/390/320 layouts, comparison dialogs, transparent download, and workbench presets passed.",
  );
} finally {
  await browser.close();
}
