import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "podstead-website",
    compatibilityDate: "2026-11-23",
    workersDev: false,
    previewUrls: false,
    domains: ["podstead.wking.dev"],
    assets: { notFoundHandling: "404-page" },
  },
});
