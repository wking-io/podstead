import process from "node:process";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./test",
  testMatch: "**/*.spec.ts",
  outputDir: "../test-results/docs-browser",
  use: { baseURL: "http://localhost:4173", trace: "retain-on-failure" },
  webServer: {
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    command: "npm run preview",
    url: "http://localhost:4173/docs/",
    reuseExistingServer: !process.env.CI,
    timeout: 90_000,
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1360, height: 960 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, isMobile: true } },
    { name: "small-phone", use: { viewport: { width: 320, height: 740 }, isMobile: true } },
  ],
});
