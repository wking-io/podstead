import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./test",
  testMatch: "**/*.spec.ts",
  outputDir: "../test-results/docs-browser",
  use: { baseURL: "http://127.0.0.1:4174", trace: "retain-on-failure" },
  webServer: {
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    command: "npm run preview -- --port 4174 --strictPort",
    url: "http://127.0.0.1:4174/docs/",
    reuseExistingServer: false,
    timeout: 90_000,
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1360, height: 960 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, isMobile: true } },
    { name: "small-phone", use: { viewport: { width: 320, height: 740 }, isMobile: true } },
  ],
});
