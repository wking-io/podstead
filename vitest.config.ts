import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { bindings } from "./test/bindings.ts";

export default defineConfig({
  plugins: [
    cloudflareTest({
      config: "./apps/worker/cloudflare.config.ts",
      miniflare: { bindings },
    }),
  ],
  test: { include: ["test/**/*.test.ts"], testTimeout: 30_000 },
});
