import { defineConfig } from "@playwright/test";
import { reserveBrowserPort } from "../test/free-port.js";

const port = await reserveBrowserPort();

const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./test",
  testMatch: "**/*.spec.ts",
  outputDir: `../test-results/docs-browser/${port}`,
  use: { baseURL, trace: "retain-on-failure" },
  webServer: {
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    command: `npm run preview -- --port ${port} --strictPort --bypass-lock`,
    url: `${baseURL}/docs/`,
    reuseExistingServer: false,
    timeout: 90_000,
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1360, height: 960 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, isMobile: true } },
    { name: "small-phone", use: { viewport: { width: 320, height: 740 }, isMobile: true } },
  ],
});
