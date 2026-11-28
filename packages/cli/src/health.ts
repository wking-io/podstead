import { setTimeout } from "node:timers/promises";

export async function verifyInstallationHealth(
  origin: string,
  options: {
    fetch?: typeof fetch;
    wait?: (ms: number) => Promise<unknown>;
    attempts?: number;
  } = {},
) {
  const request = options.fetch ?? fetch;
  const wait = options.wait ?? setTimeout;
  const attempts = options.attempts ?? 12;
  let detail = "MCP discovery is not ready";
  for (let attempt = 0; attempt < attempts; attempt++) {
    let ready = false;
    try {
      const response = await request(`${origin}/.well-known/oauth-protected-resource/mcp`, {
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
      });
      ready =
        response.ok &&
        ((await response.json()) as { resource?: string }).resource === `${origin}/mcp`;
      detail = `MCP discovery returned HTTP ${response.status} without the expected resource`;
    } catch (error) {
      const cause =
        error instanceof Error ? (error.cause as { code?: string } | undefined) : undefined;
      detail =
        cause?.code === "ENOTFOUND"
          ? "the hostname is not resolving yet"
          : "MCP discovery is unreachable";
    }
    if (ready) {
      const response = await request(`${origin}/api/shows`, {
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
      }).catch(() => null);
      if (!response) {
        detail = "the owner route is unreachable";
      } else {
        if (![302, 401, 403].includes(response.status))
          throw new Error(
            "Deployment finished, but the owner authentication health check failed. Inspect Access before use; state was retained.",
          );
        return;
      }
    }
    if (attempt + 1 < attempts) await wait(5000);
  }
  throw new Error(
    `Deployment finished, but health checks are not ready: ${detail}. Check DNS propagation and Access protocol routes. Resources and state were retained; inspect the plan before retrying.`,
  );
}
