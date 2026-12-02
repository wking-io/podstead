import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "podstead-landing-preview",
    compatibilityDate: "2026-12-01",
    workersDev: true,
    previewUrls: true,
    assets: { notFoundHandling: "none" },
  },
});
