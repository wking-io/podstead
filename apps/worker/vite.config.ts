import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";
import { cloudflareChunks } from "vite-plugin-cloudflare-chunks";

export default defineConfig(({ mode }) => ({
  plugins: [
    cloudflare({
      persistState: process.env.PODSTEAD_STATE_DIR
        ? { path: process.env.PODSTEAD_STATE_DIR }
        : mode === "browser"
          ? false
          : { path: "../../.cloudflare/state" },
    }),
    cloudflareChunks(),
  ],
  publicDir: mode === "browser" ? "../../public" : "../../.podstead/assets",
  envDir: "../..",
  server: {
    host: "127.0.0.1",
    port: mode === "browser" ? Number(process.env.PODSTEAD_BROWSER_PORT ?? 8788) : 8787,
    strictPort: true,
  },
}));
