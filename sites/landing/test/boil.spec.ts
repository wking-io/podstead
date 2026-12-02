import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "no-preference" });

for (const drawing of ["reaper", "sink", "cloud"]) {
  const frames = drawing === "sink" ? 12 : 3;
  const rate = drawing === "sink" ? 2 : 1;
  test(`${drawing}: cached redraws animate without rendering on every tick`, async ({ page }) => {
    await page.goto("/");
    const art = page.locator(`.${drawing}-art`);

    await expect(art).toHaveAttribute("data-boil-state", "playing");
    await expect(art).toHaveAttribute("data-boil-frames", String(frames));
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
            : node.classList.contains("cloud-art") ? ".cloud-art" : ".reaper-art",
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
    expect(
      await art.evaluate((node) => node.getAnimations()[0]?.effect?.getTiming().duration),
    ).toBe((frames * 1000) / (6 * rate));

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
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(art).toHaveAttribute("data-boil-state", "playing");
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

}
