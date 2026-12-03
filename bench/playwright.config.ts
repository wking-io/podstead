import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { browserOrigin, browserTestTimeout, reserveBrowserPort } from "../test/browser-server";

const port = await reserveBrowserPort();

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  timeout: 180_000,
  workers: 1,
  retries: 0,
  expect: { timeout: browserTestTimeout },
  use: {
    baseURL: browserOrigin(),
    browserName: "chromium",
    viewport: { width: 1280, height: 900 },
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  outputDir: "../test-results/benchmark-browser",
  webServer: {
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    command: "node bench/server.mjs",
    url: browserOrigin(),
    env: { PODSTEAD_BROWSER_PORT: port },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
