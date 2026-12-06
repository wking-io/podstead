import { defineConfig, defineWorker } from "cf/config";

const entrypoint = await import("./src/index.ts", { with: { type: "cf-worker" } });

const runtime = defineWorker({
  name: "podstead-feedback-intake",
  compatibilityDate: "2026-11-16",
  entrypoint,
  exports: { IntakeQuota: { type: "durable-object", storage: "sqlite" } } as const,
});

export default defineConfig({
  worker: {
    ...runtime,
    domains: ["feedback.podstead.wking.dev"],
    workersDev: false,
    previewUrls: false,
    env: {
      REPORTS: { type: "r2", name: "podstead-feedback-reports" } as const,
      SOURCE_LIMIT: {
        type: "rate-limit",
        namespace: "4101",
        simple: { limit: 30, period: 60 },
      } as const,
      INSTALLATION_LIMIT: {
        type: "rate-limit",
        namespace: "4102",
        simple: { limit: 10, period: 60 },
      } as const,
      QUOTA: { type: "durable-object", worker: runtime, exportName: "IntakeQuota" } as const,
    },
  },
});
