import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./test",
  timeout: 30_000,
  workers: 2,
  updateSnapshots: "none",
  snapshotPathTemplate: "{testDir}/baselines/{platform}/{projectName}/{arg}{ext}",
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", testIgnore: /visual\.spec\.ts/, use: { browserName: "webkit" } },
  ],
  use: {
    baseURL: "http://127.0.0.1:5178",
    viewport: { width: 1280, height: 1000 },
    reducedMotion: "reduce",
    locale: "en-US",
    timezoneId: "UTC",
  },
  webServer: {
    command: "npx vite preview --host 127.0.0.1 --port 5178",
    url: "http://127.0.0.1:5178",
    reuseExistingServer: true,
  },
});
