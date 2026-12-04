import { defineConfig, devices } from "@playwright/test";
import { reserveBrowserPort } from "../../test/free-port.js";

const port = await reserveBrowserPort();

const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./test",
  testMatch: ["prepared-artwork.spec.ts", "pencil.spec.ts"],
  grep: /@production/,
  workers: 2,
  outputDir: `test-results/production-${port}`,
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chromium" } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    command: `npm run preview -- --port ${port} --strictPort --bypass-lock --mode browser`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
