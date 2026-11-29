import { Schema } from "effect";
import { setTimeout } from "node:timers/promises";

export async function verifyInstallationHealth(
  origin: string,
  options: {
    fetch?: typeof fetch;
    wait?: (ms: number) => Promise<void>;
    attempts?: number;
  } = {},
) {
  const request = options.fetch ?? fetch;
  const wait = options.wait ?? setTimeout;
  const attempts = options.attempts ?? 12;
  let detail = "MCP discovery is not ready";

  for (let attempt = 0; attempt < attempts; attempt++) {
    const discovery = await discoveryHealth(origin, request);
    const ready = discovery.ready;
    detail = discovery.detail;

    if (ready) {
      const response = await request(`${origin}/api/shows`, {
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);

      if (!response) {
        detail = "the owner route is unreachable";
      } else {
        if (![302, 401, 403].includes(response.status)) {
          throw new Error(
            "Deployment finished, but the owner authentication health check failed. Inspect Access before use; state was retained.",
          );
        }

        return;
      }
    }

    if (attempt + 1 < attempts) {
      await wait(5000);
    }
  }

  throw new Error(
    `Deployment finished, but health checks are not ready: ${detail}. Check DNS propagation and Access protocol routes. Resources and state were retained; inspect the plan before retrying.`,
  );
}

async function discoveryHealth(origin: string, request: typeof fetch) {
  let ready = false;
  let detail: string;

  try {
    const response = await request(`${origin}/.well-known/oauth-protected-resource/mcp`, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });

    ready =
      response.ok &&
      Schema.is(Schema.Struct({ resource: Schema.Literal(`${origin}/mcp`) }))(
        await response.json(),
      );
    detail = `MCP discovery returned HTTP ${response.status} without the expected resource`;
  } catch (error) {
    const dnsFailure = Schema.is(Schema.Struct({ code: Schema.Literal("ENOTFOUND") }))(
      error instanceof Error ? error.cause : undefined,
    );

    detail = dnsFailure ? "the hostname is not resolving yet" : "MCP discovery is unreachable";
  }

  return { ready, detail };
}
