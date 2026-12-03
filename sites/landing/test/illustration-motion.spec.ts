import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "no-preference" });

test("hover swings the scythe once, restores boil, and supports keyboard replay", async ({
  page,
}) => {
  const errors: Array<string> = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  const art = page.locator(".reaper-art");
  const trigger = page.getByRole("button", { name: "Swing the scythe — Slash your hosting costs" });
  await expect(art).toHaveAttribute("data-slash-state", "ready");
  await expect(art).toHaveAttribute("data-slash-frames", "16");
  const builds = await art.getAttribute("data-slash-renders");
  await trigger.evaluate((node) => {
    node.addEventListener(
      "pointerenter",
      () => {
        node
          .querySelector(".reaper-art")
          ?.getAnimations()
          .find((animation) => animation.effect?.getTiming().duration === 1000)
          ?.pause();
      },
      { once: true },
    );
  });
  await trigger.hover();
  await expect(art).toHaveAttribute("data-slash-state", "playing");
  const samples: Array<string> = [];

  for (const time of [0, 210, 340, 600]) {
    const value = await art.evaluate(async (node, ms) => {
      const action = node.getAnimations().find((a) => a.effect?.getTiming().duration === 1000);

      if (!action) {
        throw new Error("Slash animation missing");
      }

      action.pause();
      action.currentTime = ms;
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });

      return getComputedStyle(node).maskImage;
    }, time);

    samples.push(value);
  }

  expect(new Set(samples).size).toBe(4);
  await trigger.click();
  await expect(art).toHaveAttribute("data-slash-count", "1");
  await art.evaluate((node) =>
    node
      .getAnimations()
      .find((a) => a.effect?.getTiming().duration === 1000)
      ?.finish(),
  );
  await expect(art).toHaveAttribute("data-slash-state", "ready");
  expect(await art.evaluate((node) => node.getAnimations().length)).toBe(1);
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(art).toHaveAttribute("data-slash-count", "2");
  await expect(art).toHaveAttribute("data-slash-state", "ready");
  expect(await art.getAttribute("data-slash-renders")).toBe(builds);
  expect(errors).toEqual([]);
});

test("motion preferences and suspension cancel a slash without replaying it later", async ({
  page,
}) => {
  await page.goto("/");
  const art = page.locator(".reaper-art");
  const trigger = page.locator(".reaper-trigger");
  await expect(art).toHaveAttribute("data-slash-state", "ready");
  await trigger.hover();
  await expect(art).toHaveAttribute("data-slash-state", "playing");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(art).toHaveAttribute("data-slash-state", "reduced-motion");
  expect(await art.evaluate((node) => node.getAnimations().length)).toBe(0);
  await trigger.click();
  await expect(art).toHaveAttribute("data-slash-count", "1");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(art).toHaveAttribute("data-slash-state", "ready");
  await trigger.click();
  await expect(art).toHaveAttribute("data-slash-state", "playing");
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
  await expect(art).toHaveAttribute("data-slash-state", "hidden");
  expect(await art.evaluate((node) => node.getAnimations().length)).toBe(0);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow")));
  await expect(art).toHaveAttribute("data-slash-state", "ready");
  await expect(art).toHaveAttribute("data-slash-count", "2");
});

test("mobile tap target contains the drawing after viewport changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const art = page.locator(".reaper-art");
  const trigger = page.locator(".reaper-trigger");
  await expect(art).toHaveAttribute("data-slash-state", "ready");
  const initial = await art.boundingBox();

  if (!initial) {
    throw new Error("Reaper is missing");
  }

  expect(initial.width).toBeCloseTo(220, 0);
  expect(await trigger.boundingBox()).toEqual(initial);
  await page.setViewportSize({ width: 1512, height: 982 });
  await expect.poll(async () => (await trigger.boundingBox())?.width).toBeCloseTo(341.2, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await trigger.boundingBox())?.width).toBeCloseTo(220, 0);
  expect(await trigger.boundingBox()).toEqual(await art.boundingBox());
  await trigger.dispatchEvent("click", { pointerType: "touch" });
  await expect(art).toHaveAttribute("data-slash-state", "playing");
  await expect(art).toHaveAttribute("data-slash-state", "ready");
});
