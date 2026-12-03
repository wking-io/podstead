import { expect, test } from "@playwright/test";
import { defaultRecipe } from "../src/sketch-settings";

test("the approved recipe is fixed and the published page has no design panels", async ({
  page,
}) => {
  const recipe = defaultRecipe();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript((saved) => {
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
  await page.goto("/");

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
  await expect(page.locator(".reaper-art")).toHaveCSS("background-color", "rgb(166, 0, 121)");
  const before = await page.locator(".reaper-art").screenshot();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator(".reaper-art")).toHaveAttribute("data-seed", recipe.settings.seed);
  expect(await page.locator(".reaper-art").screenshot()).toEqual(before);
});
