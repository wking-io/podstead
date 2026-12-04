import { expect, test } from "@playwright/test";
import { defaultRecipe } from "../src/sketch-settings";

test("the approved recipe is fixed and the published page has no design panels", async ({
  page,
}) => {
  const recipe = defaultRecipe();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const reaper = page.locator(".reaper-art");
  await expect(reaper).toHaveAttribute("data-boil-frames", "1");
  const before = await reaper.screenshot();

  await page.evaluate((saved) => {
    localStorage.removeItem("podstead:theme");
    localStorage.setItem(
      "podstead:sketch",
      JSON.stringify({
        ...saved,
        settings: { ...saved.settings, seed: "OLD-DRAFT", ink: "#000000" },
        boil: { enabled: false, amount: 2, fps: 12 },
        followTheme: false,
      }),
    );
  }, recipe);
  await page.reload();

  for (const drawing of ["agent", "reaper", "sink", "cloud"]) {
    await expect(page.locator(`.${drawing}-art`)).toHaveAttribute(
      "data-seed",
      recipe.settings.seed,
    );
    await expect(page.locator(`.${drawing}-art`)).toHaveAttribute(
      "data-boil-state",
      "reduced-motion",
    );
  }

  await expect(
    page.locator(
      ".design-controls,.sketch-controls,.layout-toolbar,.layout-overlay,.layout-handle,dialog,select,input[type=range]",
    ),
  ).toHaveCount(0);
  await expect(reaper).toHaveCSS("background-color", "rgb(166, 0, 121)");
  await expect(reaper).toHaveAttribute("data-boil-frames", "1");
  await expect.poll(async () => (await reaper.screenshot()).equals(before)).toBe(true);
});
