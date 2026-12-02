import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "no-preference" });

for (const drawing of ["reaper", "sink"]) {
  const frames = drawing === "sink" ? 12 : 3;
  const rate = drawing === "sink" ? 2 : 1;
  test(`${drawing}: cached redraws animate without rendering on every tick`, async ({ page }) => {
    await page.goto("/");
    const art = page.locator(`.${drawing}-art`);

    await expect(art).toHaveAttribute("data-boil-state", "playing");
    await expect(art).toHaveAttribute("data-boil-frames", String(frames));
    await page.locator("#sketch-controls summary").click();
    await page.getByRole("button", { name: "Inspect texture", exact: true }).click();
    const count = await art.getAttribute("data-rendered-frames");
    const snapshots: Array<string> = [];

    for (const time of [
      0,
      1000 / (6 * rate) + 2,
      2000 / (6 * rate) + 2,
      (frames * 1000) / (6 * rate) + 2,
    ]) {
      const result = await art.evaluate(async (node, currentTime) => {
        const previews = document.querySelectorAll<HTMLElement>(
          node.classList.contains("sink-art")
            ? ".sink-art"
            : ".reaper-art, .sketch-preview, .sketch-large-preview",
        );

        for (const preview of previews) {
          for (const animation of preview.getAnimations()) {
            animation.pause();
            animation.currentTime = currentTime;
          }
        }

        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => resolve());
        });
        const mask = getComputedStyle(node).maskImage;

        return {
          fingerprint: mask.slice(-100),
          synchronized: [...previews].every(
            (preview) => getComputedStyle(preview).maskImage === mask,
          ),
        };
      }, time);

      expect(result.synchronized).toBe(true);
      snapshots.push(result.fingerprint);
    }

    expect(new Set(snapshots.slice(0, 3)).size).toBe(3);
    expect(snapshots[3]).toBe(snapshots[0]);
    expect(await art.getAttribute("data-rendered-frames")).toBe(count);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByLabel("Boil speed", { exact: true }).fill("12");
    expect(
      await art.evaluate((node) => node.getAnimations()[0]?.effect?.getTiming().duration),
    ).toBe((frames * 1000) / (12 * rate));
    expect(await art.getAttribute("data-rendered-frames")).toBe(count);
    await page.getByLabel("Line boil", { exact: true }).uncheck();
    await expect(art).toHaveAttribute("data-boil-state", "off");
    expect(await art.evaluate((node) => node.getAnimations().length)).toBe(0);
    expect(
      await art.evaluate((node) => getComputedStyle(node).maskImage === node.style.maskImage),
    ).toBe(true);
    await page.getByLabel("Line boil", { exact: true }).check();
    await expect(art).toHaveAttribute("data-boil-state", "playing");
    expect(await art.getAttribute("data-rendered-frames")).toBe(count);
  });

  test(`${drawing}: motion preference and page suspension stop playback, then resume the same cache`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const art = page.locator(`.${drawing}-art`);

    await expect(art).toHaveAttribute("data-boil-state", "reduced-motion");
    await expect(art).toHaveAttribute("data-boil-frames", "1");
    expect(await art.evaluate((node) => node.getAnimations().length)).toBe(0);
    await page.locator("#sketch-controls summary").click();
    await expect(page.locator("#sketch-boil-note")).toBeVisible();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(art).toHaveAttribute("data-boil-state", "playing");
    await expect(page.locator("#sketch-boil-note")).toBeHidden();
    const count = await art.getAttribute("data-rendered-frames");

    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
    await expect(art).toHaveAttribute("data-boil-state", "hidden");
    expect(await art.evaluate((node) => node.getAnimations().length)).toBe(0);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow")));
    await expect(art).toHaveAttribute("data-boil-state", "playing");
    expect(await art.getAttribute("data-rendered-frames")).toBe(count);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(art).toHaveAttribute("data-boil-state", "reduced-motion");
    expect(await art.evaluate((node) => node.getAnimations().length)).toBe(0);
  });

  test(`${drawing}: boil settings persist and rapid edits cannot restore an obsolete drawing`, async ({
    page,
  }) => {
    await page.goto("/");
    const art = page.locator(`.${drawing}-art`);

    await expect(art).toHaveAttribute("data-boil-state", "playing");
    await page.locator("#sketch-controls summary").click();
    await page.getByLabel("Boil amount", { exact: true }).fill("2");
    await page.getByLabel("Boil speed", { exact: true }).fill("4");
    await page.getByLabel("Seed", { exact: true }).fill("OBSOLETE");
    await page.getByLabel("Seed", { exact: true }).fill("FINAL-BOIL");
    await expect(art).toHaveAttribute("data-boil-state", "playing");
    await expect(art).toHaveAttribute("data-seed", "FINAL-BOIL");
    await page.getByLabel("Line boil", { exact: true }).uncheck();
    await page.reload();
    await expect(art).toHaveAttribute("data-boil-state", "off");
    await expect(art).toHaveAttribute("data-seed", "FINAL-BOIL");
    await page.locator("#sketch-controls summary").click();
    await expect(page.getByLabel("Boil amount", { exact: true })).toHaveValue("2");
    await expect(page.getByLabel("Boil speed", { exact: true })).toHaveValue("4");
    await page.getByLabel("Line boil", { exact: true }).check();
    await expect(art).toHaveAttribute("data-boil-state", "playing");
    await page.getByLabel("Boil amount", { exact: true }).fill("0");
    await expect(art).toHaveAttribute("data-boil-state", "off");
    expect(await art.evaluate((node) => node.getAnimations().length)).toBe(0);
  });
}
