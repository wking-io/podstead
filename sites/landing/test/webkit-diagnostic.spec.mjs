import { test } from "@playwright/test";

for (const agent of [true, false]) {
  test(`profile rendering with agent ${agent}`, async ({ page }) => {
    if (!agent) {
      await page.route("**/src/agent-preview.ts", (route) => route.fulfill({
        contentType: "application/javascript",
        body: "export function createAgentPreview(){return {update(){},setInk(){}}}",
      }));
    }
    await page.addInitScript(() => {
      window.__webkitProfile = {};
      for (const name of ["fill", "stroke", "drawImage", "getImageData", "putImageData"]) {
        const original = CanvasRenderingContext2D.prototype[name];
        const samples = window.__webkitProfile[name] = { count: 0, total: 0, max: 0 };
        CanvasRenderingContext2D.prototype[name] = function (...args) {
          const start = performance.now();
          const result = original.apply(this, args);
          const elapsed = performance.now() - start;
          samples.count++;
          samples.total += elapsed;
          samples.max = Math.max(samples.max, elapsed);
          return result;
        };
      }
      window.__webkitFrames = [];
      new MutationObserver(() => {
        const canvas = document.querySelector(".agent-art");
        if (canvas) window.__webkitFrames.push({ at: performance.now(), ...canvas.dataset });
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-rendered-frames"] });
    });
    await page.goto("/");
    await page.waitForTimeout(8000);
    console.log("[DEBUG-webkit-profile]", JSON.stringify(await page.evaluate(() => ({
      profile: window.__webkitProfile,
      frames: window.__webkitFrames,
      preparation: document.documentElement.dataset.artworkPreparation,
      artwork: [...document.querySelectorAll(".artwork-fixed, .reaper-art")].map((node) => ({ ...node.dataset })),
    }))));
  });
}
