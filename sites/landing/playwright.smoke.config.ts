import { defineConfig } from "@playwright/test";
import production from "./playwright.production.config";

export default defineConfig({
  ...production,
  testMatch: ["landing.spec.ts", "button-copy.spec.ts", "navigation.spec.ts"],
  grep: /@smoke/,
  projects: [{ name: "chromium", use: { browserName: "chromium", channel: "chromium" } }],
});
