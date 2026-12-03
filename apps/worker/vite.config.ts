import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  plugins: [
    cloudflare({
      persistState: process.env.PODSTEAD_STATE_DIR
        ? { path: process.env.PODSTEAD_STATE_DIR }
        : mode === "browser"
          ? false
          : { path: "../../.cloudflare/state" },
    }),
  ],
  publicDir: "../../.podstead/assets",
  envDir: "../..",
  server: { host: "127.0.0.1", port: mode === "browser" ? 8788 : 8787, strictPort: true },
}));
