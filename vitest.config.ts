import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          ADMIN_TOKEN: "test-admin-key-not-for-production-1234567890",
          MCP_TOKEN: "test-agent-key-not-for-production-0987654321",
        },
      },
    }),
  ],
  test: { include: ["test/**/*.test.ts"], testTimeout: 30000 },
});
