import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  plugins: [
    cloudflare({
      persistState: {
        path:
          process.env.PODSTEAD_STATE_DIR ??
          (mode === "browser" ? "../../.cloudflare/browser-tests" : "../../.cloudflare/state"),
      },
    }),
  ],
  publicDir: mode === "browser" ? "../../public" : "../../.r2cast/assets",
  envDir: "../..",
  server: { host: "127.0.0.1", port: mode === "browser" ? 8788 : 8787, strictPort: true },
}));
