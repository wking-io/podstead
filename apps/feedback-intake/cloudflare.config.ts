import { defineConfig, defineWorker } from "cf/config";

const entrypoint = await import("./src/index.ts", { with: { type: "cf-worker" } });

const runtime = defineWorker({
  name: "podstead-feedback-intake",
  compatibilityDate: "2026-11-16",
  entrypoint,
});

export default defineConfig({
  worker: {
    ...runtime,
    domains: ["feedback.podstead.wking.dev"],
    workersDev: false,
    previewUrls: false,
    env: {
      REPORTS: { type: "r2", name: "podstead-feedback-reports" } as const,
    },
  },
});
