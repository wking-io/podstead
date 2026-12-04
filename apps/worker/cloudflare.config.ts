import { defineConfig, defineWorker } from "cf/config";
import {
  localWorker,
  localWorkerExports,
  localWorkerName,
} from "../../packages/installer/src/local-worker.ts";

const entrypoint = await import("../../src/index.ts", { with: { type: "cf-worker" } });

const runtime = defineWorker({
  name: localWorkerName,
  compatibilityDate: "2026-11-16",
  entrypoint,
  exports: localWorkerExports,
});

export default defineConfig(({ mode }) => ({
  worker: {
    ...runtime,
    ...localWorker(
      runtime,
      mode === "browser" ? Number(process.env.PODSTEAD_BROWSER_PORT ?? 8788) : 8787,
    ),
    observability: {
      enabled: true,
      headSamplingRate: 0.1,
    },
  },
}));
