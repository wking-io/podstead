import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./test/browser",
  timeout: 60_000,
  workers: 1,
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    {
      name: "webkit",
      testMatch: /(?:ui-guardrails|distribution-task)\.spec\.ts/,
      use: { browserName: "webkit" },
    },
  ],
  use: { baseURL: "http://localhost:8788", viewport: { width: 1440, height: 1000 } },
  webServer: {
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    cwd: fileURLToPath(new URL("./apps/worker/", import.meta.url)),
    command: "node ../../node_modules/cf/bin/cf dev --mode browser",
    url: "http://localhost:8788",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
