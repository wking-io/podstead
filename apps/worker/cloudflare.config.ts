import { bindings, defineConfig, defineWorker, exports } from "cf/config";

const entrypoint = await import("../../src/index.ts", { with: { type: "cf-worker" } });

const runtime = defineWorker({
  name: "podstead",
  compatibilityDate: "2026-11-16",
  entrypoint,
  exports: {
    Directory: exports.durableObject({ storage: "sqlite" }),
    Podcast: exports.durableObject({ storage: "sqlite" }),
  },
});

export default defineConfig(({ mode }) => ({
  worker: {
    ...runtime,
    compatibilityFlags: ["nodejs_compat"],
    observability: {
      enabled: true,
      headSamplingRate: 0.1,
    },
    assets: {
      runWorkerFirst: ["/api/*", "/local/*", "/mcp", "/authorize", "/oauth/*", "/.well-known/*"],
    },
    env: {
      PUBLIC_BASE_URL: bindings.text<string>(
        `http://localhost:${mode === "browser" ? (process.env.PODSTEAD_BROWSER_PORT ?? "8788") : "8787"}/local`,
      ),
      LOCAL_MEDIA: bindings.text<string>("true"),
      AUTH_MODE: bindings.text<string>("local"),
      ACCESS_TEAM_DOMAIN: bindings.text<string>(""),
      ACCESS_AUD: bindings.text<string>(""),
      FEEDBACK_MODE: bindings.text<string>("off"),
      FEEDBACK_REPOSITORY: bindings.text<string>(""),
      OAUTH_KV: bindings.kv({
        id: "local-oauth-only",
      }),
      PUBLIC: bindings.r2({
        name: "podstead-public",
      }),
      PRIVATE: bindings.r2({
        name: "podstead-private",
      }),
      DIRECTORY: bindings.durableObject<typeof runtime, "Directory">({
        worker: runtime,
        exportName: "Directory",
      }),
      PODCASTS: bindings.durableObject<typeof runtime, "Podcast">({
        worker: runtime,
        exportName: "Podcast",
      }),
      ASSETS: bindings.assets(),
      OWNER_EMAIL: bindings.text<string>("owner@example.com"),
    },
  },
}));
