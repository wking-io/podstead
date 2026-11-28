import { handleMcp } from "./mcp";
import { operationRoute, transferRoute, previewRoute, errorStatus } from "./operations";
import { DomainError, remoteError } from "@r2cast/contracts";
import { oauthRoute } from "./oauth";
import { body, json, serveObject } from "./http";
import { uploads } from "./uploads";
import { distributionUpdateSchema, providerSchema } from "./distribution";
import { z } from "zod";
import { agentAuthorized, identity, checkOrigin, localAuth, accessConfigured } from "./auth";
import { publicKey, categories, episodeSchema, showSchema, slugSchema } from "./model";
export { Directory, Podcast } from "./podcast";

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  // Retired ingestion routes never authenticate, read a body or reach storage.
  if (url.pathname.startsWith("/api/feedback/")) return json({ error: "Not found" }, 404);
  if (url.pathname === "/" && ["GET", "HEAD"].includes(request.method)) {
    const response = json({
      name: "R2cast",
      version: "0.2.0",
      mcp: `${url.origin}/mcp`,
      ui: "on-demand task views",
    });
    return request.method === "HEAD" ? new Response(null, { headers: response.headers }) : response;
  }
  if (
    url.pathname === "/authorize" ||
    url.pathname.startsWith("/oauth/") ||
    url.pathname.startsWith("/.well-known/")
  )
    return oauthRoute(request, env, ctx);
  if (url.pathname.startsWith("/api/transfers/")) return transferRoute(request, env);
  if (url.pathname.startsWith("/api/preview/")) return previewRoute(request, env);
  if (url.pathname.startsWith("/api/v1/"))
    return operationRoute(request, env, url.pathname.slice(8));
  if (
    url.pathname.startsWith("/local/") &&
    env.LOCAL_MEDIA === "true" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  )
    return serveObject(request, env.PUBLIC, url.pathname.slice(7));
  if (url.pathname === "/mcp") return handleMcp(request, env, ctx);
  if (url.pathname.startsWith("/api/agent/")) {
    checkOrigin(request);
    if (!agentAuthorized(request, env)) return json({ error: "Invalid agent key." }, 401);
    const match = /^\/api\/agent\/shows\/([^/]+)\/uploads(?:\/(part|complete))?$/.exec(
      url.pathname,
    );
    if (!match) return json({ error: "Not found" }, 404);
    const slug = slugSchema.parse(match[1]);
    if (!(await env.DIRECTORY.getByName("directory").exists(slug)))
      return json({ error: "Podcast not found" }, 404);
    return uploads(request, env, slug, match[2] ?? "", url, true);
  }
  if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
  checkOrigin(request);
  const local = localAuth(request, env);
  const ready = local || accessConfigured(env);
  if (url.pathname === "/api/session" && request.method === "GET") {
    const user = ready ? await identity(request, env) : null;
    return json({ mode: local ? "local" : "access", configured: ready, user });
  }
  if (url.pathname === "/api/session")
    return json(
      {
        error: local
          ? "Local development does not require login."
          : "Sign in through Cloudflare Access.",
      },
      405,
    );
  if (!ready)
    return json({ error: "Cloudflare Access is not configured. See docs/access.md." }, 503);
  if (!(await identity(request, env)))
    return json(
      {
        error: local
          ? "Use the local studio without an Authorization header."
          : "Sign in through Cloudflare Access.",
      },
      401,
    );
  if (
    local &&
    !["GET", "HEAD"].includes(request.method) &&
    request.headers.get("origin") !== url.origin
  )
    return json({ error: "Local admin writes require a matching Origin header." }, 403);
  const directory = env.DIRECTORY.getByName("directory");
  if (url.pathname === "/api/shows") {
    if (request.method === "GET")
      return json({ ...(await directory.list(url.searchParams.get("after") ?? "")), categories });
    if (request.method === "POST") {
      const { slug, title } = z
        .object({ slug: slugSchema, title: showSchema.shape.title })
        .parse(await body(request));
      await directory.create(slug);
      const podcast = env.PODCASTS.getByName(slug);
      await podcast.initialize(slug, title);
      return json(await podcast.snapshot(), 201);
    }
  }
  const match = /^\/api\/shows\/([^/]+)(?:\/(.*))?$/.exec(url.pathname);
  if (!match) return json({ error: "Not found" }, 404);
  const slug = slugSchema.parse(match[1]);
  const rest = match[2] ?? "";
  if (!(await directory.exists(slug))) return json({ error: "Podcast not found" }, 404);
  const podcast = env.PODCASTS.getByName(slug);
  await podcast.initialize(slug);
  if (rest === "distribution" && request.method === "GET")
    return json(await podcast.distributionSnapshot());
  const distribution = /^distribution\/([^/]+)(?:\/(submit|check))?$/.exec(rest);
  if (distribution) {
    const provider = providerSchema.parse(distribution[1]);
    if (!distribution[2] && request.method === "PUT") {
      const data = z
        .object({ record: distributionUpdateSchema, revision: z.number().int().nonnegative() })
        .strict()
        .parse(await body(request));
      return json(await podcast.saveDistribution(provider, data.record, data.revision));
    }
    if (distribution[2] && request.method === "POST") {
      const data = z
        .object({ revision: z.number().int().nonnegative() })
        .strict()
        .parse(await body(request));
      return json(
        await podcast.runDistributionAction(
          provider,
          distribution[2] as "submit" | "check",
          data.revision,
        ),
      );
    }
    return json({ error: "Method not allowed" }, 405);
  }
  if (rest === "" && request.method === "GET")
    return json(await podcast.snapshot(url.searchParams.get("after") ?? ""));
  if (rest === "" && request.method === "PUT") {
    const data = z
      .object({ show: showSchema, revision: z.number().int().positive() })
      .parse(await body(request));
    return json(await podcast.saveShow(data.show, data.revision));
  }
  if (rest === "publish" && request.method === "POST") return json(await podcast.republish(), 202);
  const episode = /^episodes\/([a-f0-9-]{36})$/.exec(rest);
  if (episode && request.method === "GET")
    return json(await podcast.getEpisode(z.uuid().parse(episode[1])));
  const preview = /^episodes\/([a-f0-9-]{36})\/audio$/.exec(rest);
  if (preview && ["GET", "HEAD"].includes(request.method)) {
    const item = await podcast.getEpisode(z.uuid().parse(preview[1]));
    if (!item.audio) throw new Error("404:This episode has no audio.");
    const key = item.audio.key;
    const privateCopy = await env.PRIVATE.head(key);
    return serveObject(
      request,
      privateCopy ? env.PRIVATE : env.PUBLIC,
      privateCopy ? key : publicKey(key),
      true,
    );
  }
  if (episode && request.method === "PUT") {
    const id = z.uuid().parse(episode[1]);
    const data = z
      .object({ episode: episodeSchema, revision: z.number().int().nonnegative() })
      .parse(await body(request));
    return json(await podcast.saveEpisode(id, data.episode, data.revision));
  }
  if (rest === "uploads" || rest.startsWith("uploads/"))
    return uploads(request, env, slug, rest.slice(8), url);
  return json({ error: "Not found" }, 404);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const send = async (response: Response) => {
      const path = new URL(request.url).pathname;
      if (response.ok || !/^\/api\/(transfers|preview)\//.test(path)) return response;
      const body = (await response
        .clone()
        .json()
        .catch(() => null)) as { error?: unknown } | null;
      if (body?.error && typeof body.error === "object") return response;
      const code =
        response.status === 401 || response.status === 403
          ? "Forbidden"
          : response.status === 404
            ? "NotFound"
            : response.status === 409
              ? "Conflict"
              : response.status === 412
                ? "Precondition"
                : response.status >= 500
                  ? "Storage"
                  : "Validation";
      const result = json(
        {
          error: {
            code,
            message: typeof body?.error === "string" ? body.error : "Request failed.",
            retryable: response.status >= 500,
          },
        },
        response.status,
      );
      for (const header of ["Content-Range", "Accept-Ranges", "Allow"]) {
        const value = response.headers.get(header);
        if (value) result.headers.set(header, value);
      }
      if (path.startsWith("/api/transfers/"))
        result.headers.set("Access-Control-Allow-Origin", "*");
      return result;
    };
    try {
      return send(await route(request, env, ctx));
    } catch (caught) {
      const error = remoteError(caught) ?? caught;
      if (error instanceof DomainError)
        return send(json({ error: error.message }, errorStatus[error.code]));
      if (error instanceof z.ZodError)
        return send(json({ error: error.issues.map((i) => i.message).join(" ") }, 400));
      const known = error instanceof Error && /^(4\d\d):([\s\S]*)$/.exec(error.message);
      if (known) return send(json({ error: known[2] }, Number(known[1])));
      console.error(
        JSON.stringify({
          event: "request_failed",
          message: error instanceof Error ? error.message : "Unknown error",
        }),
      );
      return send(json({ error: "The request could not be completed. Please retry." }, 500));
    }
  },
} satisfies ExportedHandler<Env>;
