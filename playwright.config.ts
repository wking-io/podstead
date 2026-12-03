import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { browserOrigin, browserTestTimeout, reserveBrowserPort } from "./test/browser-server";

const port = await reserveBrowserPort();

export default defineConfig({
  testDir: "./test/browser",
  timeout: browserTestTimeout,
  workers: 1,
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    {
      name: "webkit",
      testMatch: /(?:ui-guardrails|distribution-task)\.spec\.ts/,
      use: { browserName: "webkit" },
    },
  ],
  use: {
    baseURL: browserOrigin(),
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
  },
  webServer: {
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    cwd: fileURLToPath(new URL("./apps/worker/", import.meta.url)),
    command: "node ../../node_modules/cf/bin/cf dev --mode browser",
    url: browserOrigin(),
    env: { PODSTEAD_BROWSER_PORT: port },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
