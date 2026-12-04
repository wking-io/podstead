import { defineConfig, devices } from "@playwright/test";
import { reserveBrowserPort } from "../../test/free-port.js";

const port = await reserveBrowserPort();

const baseURL = process.env.LANDING_BASE_URL ?? `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./test",
  fullyParallel: true,
  outputDir: `test-results/browser-${port}`,
  workers: 3,
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chromium" } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: process.env.LANDING_BASE_URL
    ? undefined
    : {
        gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
        command: `npm run dev -- --port ${port} --strictPort --bypass-lock --mode browser`,
        url: baseURL,
        env: { PODSTEAD_KEEP_ARTWORK_FRAMES: "1" },
        reuseExistingServer: false,
      },
});
