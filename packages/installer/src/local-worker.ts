export const localWorkerName = "podstead";

export const localWorkerExports = {
  Directory: { type: "durable-object", storage: "sqlite" },
  Podcast: { type: "durable-object", storage: "sqlite" },
} as const;

const text = <T extends string>(value: T) => ({ type: "text", value }) as const;

export const localFeedPath = "/local/shows/SLUG/feed.xml";

const compatibilityFlags: Array<string> = ["nodejs_compat"];

const runWorkerFirst: Array<string> = [
  "/api/*",
  "/local/*",
  "/mcp",
  "/authorize",
  "/oauth/*",
  "/.well-known/*",
];

export const localWorker = <const TWorker>(worker: TWorker, port: number) => ({
  compatibilityDate: "2026-11-16",
  compatibilityFlags,
  assets: { runWorkerFirst },
  env: {
    PUBLIC_BASE_URL: text<string>(`http://localhost:${port}/local`),
    LOCAL_MEDIA: text<string>("true"),
    AUTH_MODE: text<string>("local"),
    ACCESS_TEAM_DOMAIN: text<string>(""),
    ACCESS_AUD: text<string>(""),
    AGENT_PUBLISHING: text<string>("review"),
    FEEDBACK_MODE: text<string>("off"),
    FEEDBACK_REPOSITORY: text<string>(""),
    OWNER_EMAIL: text<string>("owner@example.com"),
    OAUTH_KV: { type: "kv", id: "local-oauth-only" } as const,
    PUBLIC: { type: "r2", name: "podstead-public" } as const,
    PRIVATE: { type: "r2", name: "podstead-private" } as const,
    DIRECTORY: { type: "durable-object", worker, exportName: "Directory" } as const,
    PODCASTS: { type: "durable-object", worker, exportName: "Podcast" } as const,
    ASSETS: { type: "assets" } as const,
  },
});
