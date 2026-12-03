import { expect, test } from "@playwright/test";

test("agent stays transparent, follows theme ink, and fits the upper-left artwork row", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.clear());

  for (const width of [1512, 390, 320]) {
    await page.setViewportSize({ width, height: 982 });
    await page.goto("/");
    const art = page.locator(".agent-art");
    await expect(art).toHaveAttribute("data-ready", "true");
    await expect(art).toHaveCSS("mask-image", "none");

    const bounds = await page.evaluate(() => {
      const agent = document.querySelector(".agent-art")?.getBoundingClientRect();
      const sink = document.querySelector(".sink-art")?.getBoundingClientRect();
      const heading = document.querySelector(".wordmark-heading")?.getBoundingClientRect();

      return {
        right: agent?.right,
        center: agent ? (agent.left + agent.right) / 2 : undefined,
        sinkLeft: sink?.left,
        sinkCenter: sink ? (sink.left + sink.right) / 2 : undefined,
        bottom: agent?.bottom,
        headingTop: heading?.top,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });

    if (width <= 760) {
      expect(bounds.center).toBeLessThan(bounds.sinkCenter ?? 0);
      expect(bounds.bottom).toBeLessThan(bounds.headingTop ?? 0);
    } else {
      expect(bounds.right).toBeLessThan(bounds.sinkLeft ?? 0);
      expect(bounds.right).toBeLessThan(width / 3);
      expect(bounds.bottom).toBeLessThan(982 / 2);
    }

    expect(bounds.overflow).toBe(false);
  }

  await expect(page.locator("html")).toHaveAttribute("data-theme", "original");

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

      if (data[i + 3] >= 220) {
        solid++;

        if (Math.abs(data[i] - 166) > 1 || data[i + 1] !== 0 || Math.abs(data[i + 2] - 121) > 1) {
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

test("agent uses approved boil settings, tracks the pointer, and resumes safely after motion changes", async ({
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
  await expect(art).toHaveAttribute("data-seed", "REAPER-028");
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

  const observed = await page.locator(".agent-art").evaluate(
    (element) =>
      new Promise<{ peak: number; reopened: boolean }>((resolve) => {
        let peak = Number(element.getAttribute("data-blink") ?? 0);

        const finish = (reopened: boolean) => {
          observer.disconnect();
          clearTimeout(timer);
          resolve({ peak, reopened });
        };

        const check = () => {
          const current = Number(element.getAttribute("data-blink") ?? 0);

          if (current > peak) {
            peak = current;
          }

          if (peak > 0.7 && current === 0) {
            finish(true);
          }
        };

        const observer = new MutationObserver(check);
        observer.observe(element, { attributes: true, attributeFilter: ["data-blink"] });
        const timer = setTimeout(() => finish(false), 8000);
        check();
      }),
  );

  expect(observed.peak).toBeGreaterThan(0.7);
  expect(observed.reopened).toBe(true);
});
