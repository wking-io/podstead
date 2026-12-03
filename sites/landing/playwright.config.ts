import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.LANDING_BASE_URL ?? "http://127.0.0.1:5181";

export default defineConfig({
  testDir: "./test",
  fullyParallel: true,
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
        command: "npm run dev -- --port 5181 --strictPort",
        url: "http://127.0.0.1:5181",
        reuseExistingServer: false,
      },
});
