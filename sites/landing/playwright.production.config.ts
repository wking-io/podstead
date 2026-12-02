import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./test",
  testMatch: "prepared-artwork.spec.ts",
  grep: /prepared masks stay visible/,
  workers: 2,
  use: { baseURL: "http://127.0.0.1:4181", trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chromium" } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    command: "npm run preview -- --port 4181 --strictPort",
    url: "http://127.0.0.1:4181",
    reuseExistingServer: false,
  },
});
