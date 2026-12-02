import { expect, test } from "@playwright/test";

test("agent stays transparent, follows theme ink, and fits the upper-left artwork row", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });

  for (const width of [1512, 390, 320]) {
    await page.setViewportSize({ width, height: 982 });
    await page.goto("/");
    const art = page.locator(".agent-art");
    await expect(art).toHaveAttribute("data-ready", "true");

    const bounds = await page.evaluate(() => {
      const agent = document.querySelector(".agent-art")?.getBoundingClientRect();
      const sink = document.querySelector(".sink-art")?.getBoundingClientRect();
      const heading = document.querySelector(".wordmark-heading")?.getBoundingClientRect();

      return {
        right: agent?.right,
        sinkLeft: sink?.left,
        bottom: agent?.bottom,
        headingTop: heading?.top,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });

    expect(bounds.right).toBeLessThan(bounds.sinkLeft ?? 0);

    if (width <= 760) {
      expect(bounds.bottom).toBeLessThan(bounds.headingTop ?? 0);
    } else {
      expect(bounds.right).toBeLessThan(width / 3);
      expect(bounds.bottom).toBeLessThan(982 / 2);
    }

    expect(bounds.overflow).toBe(false);
  }

  await page.locator("#theme-select").selectOption("original");

  const pixels = await page.locator(".agent-art").evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(".agent-art");

    if (!canvas) {
      throw new Error("Agent canvas missing");
    }

    const data = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;

    if (!data) {
      throw new Error("Canvas pixels missing");
    }

    let clear = 0,
      solid = 0,
      wrong = 0;

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) {
        clear++;
      }

      if (data[i + 3] === 255) {
        solid++;

        if (data[i] !== 166 || data[i + 1] !== 0 || data[i + 2] !== 121) {
          wrong++;
        }
      }
    }

    return { clear, solid, wrong };
  });

  expect(pixels.clear).toBeGreaterThan(10_000);
  expect(pixels.solid).toBeGreaterThan(10_000);
  expect(pixels.wrong).toBe(0);
});

test("agent shares boil controls, tracks the pointer, and resumes safely after motion changes", async ({
  page,
}) => {
  const errors: Array<string> = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const art = page.locator(".agent-art");
  await expect(art).toHaveAttribute("data-boil-state", "reduced-motion");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(art).toHaveAttribute("data-boil-state", "playing");
  await expect(art).toHaveAttribute("data-boil-frames", "3");
  await page.mouse.move(1200, 700);
  await expect.poll(async () => Number(await art.getAttribute("data-yaw"))).toBeGreaterThan(40);
  await page.locator("#sketch-controls summary").click();
  await page.getByLabel("Line boil", { exact: true }).uncheck();
  await expect(art).toHaveAttribute("data-boil-state", "off");
  await page.getByLabel("Seed", { exact: true }).fill("AGENT-FINAL");
  await expect(art).toHaveAttribute("data-seed", "AGENT-FINAL");
  await page.getByLabel("Line boil", { exact: true }).check();
  await expect(art).toHaveAttribute("data-boil-frames", "3");
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
  await expect(art).toHaveAttribute("data-boil-state", "hidden");
  const count = await art.getAttribute("data-rendered-frames");
  await page.waitForTimeout(400);
  expect(await art.getAttribute("data-rendered-frames")).toBe(count);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow")));
  await expect(art).toHaveAttribute("data-boil-state", "playing");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(art).toHaveAttribute("data-boil-state", "reduced-motion");
  await expect(art).toHaveAttribute("data-yaw", "24.00");
  expect(errors).toEqual([]);
});

test("agent eyes blink autonomously without pointer activity", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator(".agent-art")).toHaveAttribute("data-ready", "true");
  await expect
    .poll(async () => Number(await page.locator(".agent-art").getAttribute("data-blink")), {
      intervals: [50],
      timeout: 7000,
    })
    .toBeGreaterThan(0.7);
  await expect
    .poll(async () => Number(await page.locator(".agent-art").getAttribute("data-blink")), {
      intervals: [50],
      timeout: 1000,
    })
    .toBe(0);
});
