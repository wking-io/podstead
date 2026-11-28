import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  testDir: "./test/visual",
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  // Missing or changed references fail; only the explicit update command writes baselines.
  updateSnapshots: "none",
  snapshotPathTemplate: "{testDir}/baselines/{platform}/{arg}{ext}",
  expect: { toHaveScreenshot: { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 } },
  use: { ...base.use, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce" },
});
