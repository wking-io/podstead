import { Match, Option, Schema } from "effect";
import { handleMcp } from "./mcp";
import { operationRoute, transferRoute, previewRoute, errorStatus } from "./operations";
import { DomainError, remoteError } from "@r2cast/contracts";
import { oauthRoute } from "./oauth";
import { body, json, serveObject, RequestBodyError } from "./http";
import { uploads } from "./uploads";
import { distributionUpdateSchema, providerSchema } from "./distribution";
import { z, ZodError } from "zod";
import { agentAuthorized, identity, checkOrigin, localAuth, accessConfigured } from "./auth";
import { publicKey, categories, episodeSchema, showSchema, slugSchema } from "./model";

export { Directory, Podcast } from "./podcast";

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);

  // Retired ingestion routes never authenticate, read a body or reach storage.
  if (url.pathname.startsWith("/api/feedback/")) {
    return json({ error: "Not found" }, 404);
  }

  if (url.pathname === "/" && ["GET", "HEAD"].includes(request.method)) {
    return serviceInformation(request, url);
  }

  if (oauthPath(url.pathname)) {
    return oauthRoute(request, env, ctx);
  }

  if (url.pathname.startsWith("/api/transfers/")) {
    return transferRoute(request, env);
  }

  if (url.pathname.startsWith("/api/preview/")) {
    return previewRoute(request, env);
  }

  if (url.pathname.startsWith("/api/v1/")) {
    return operationRoute(request, env, url.pathname.slice(8));
  }

  if (localMedia(url, env)) {
    return serveObject(request, env.PUBLIC, url.pathname.slice(7));
  }

  if (url.pathname === "/mcp") {
    return handleMcp(request, env, ctx);
  }

  if (url.pathname.startsWith("/api/agent/")) {
    return legacyAgentRoute(request, env, url);
  }

  if (!url.pathname.startsWith("/api/")) {
    return env.ASSETS.fetch(request);
  }

  return legacyOwnerRoute(request, env, url);
}

function oauthPath(path: string) {
  return path === "/authorize" || path.startsWith("/oauth/") || path.startsWith("/.well-known/");
}

function localMedia(url: URL, env: Env) {
  return (
    url.pathname.startsWith("/local/") &&
    env.LOCAL_MEDIA === "true" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  );
}

function serviceInformation(request: Request, url: URL) {
  const response = json({
    name: "R2cast",
    version: "0.2.0",
    mcp: `${url.origin}/mcp`,
    ui: "on-demand task views",
  });

  return request.method === "HEAD" ? new Response(null, { headers: response.headers }) : response;
}

async function legacyOwnerRoute(request: Request, env: Env, url: URL): Promise<Response> {
  checkOrigin(request);
  const local = localAuth(request, env);
  const ready = local || accessConfigured(env);

  if (url.pathname === "/api/session") {
    return ownerSession(request, env, local, ready);
  }

  if (!ready) {
    return json({ error: "Cloudflare Access is not configured. See docs/access.md." }, 503);
  }

  if (!(await identity(request, env))) {
    return json(
      {
        error: local
          ? "Use the local studio without an Authorization header."
          : "Sign in through Cloudflare Access.",
      },
      401,
    );
  }

  if (
    local &&
    !["GET", "HEAD"].includes(request.method) &&
    request.headers.get("origin") !== url.origin
  ) {
    return json({ error: "Local admin writes require a matching Origin header." }, 403);
  }

  return legacyShowsRoute(request, env, url);
}

async function ownerSession(request: Request, env: Env, local: boolean, ready: boolean) {
  if (request.method === "GET") {
    const user = ready ? await identity(request, env) : null;

    return json({ mode: local ? "local" : "access", configured: ready, user });
  }

  return json(
    {
      error: local
        ? "Local development does not require login."
        : "Sign in through Cloudflare Access.",
    },
    405,
  );
}

async function legacyShowsRoute(request: Request, env: Env, url: URL): Promise<Response> {
  const directory = env.DIRECTORY.getByName("directory");

  if (url.pathname === "/api/shows") {
    if (request.method === "GET") {
      return json({ ...(await directory.list(url.searchParams.get("after") ?? "")), categories });
    }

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

  if (!match) {
    return json({ error: "Not found" }, 404);
  }

  const slug = slugSchema.parse(match[1]);
  const rest = match[2] ?? "";

  if (!(await directory.exists(slug))) {
    return json({ error: "Podcast not found" }, 404);
  }

  const podcast = env.PODCASTS.getByName(slug);
  await podcast.initialize(slug);

  return legacyPodcastRoute(request, env, url, slug, podcast, rest);
}

async function legacyPodcastRoute(
  request: Request,
  env: Env,
  url: URL,
  slug: string,
  podcast: ReturnType<Env["PODCASTS"]["getByName"]>,
  rest: string,
): Promise<Response> {
  if (rest === "distribution" || rest.startsWith("distribution/")) {
    return legacyDistributionRoute(request, podcast, rest);
  }

  if (rest === "" && request.method === "GET") {
    return json(await podcast.snapshot(url.searchParams.get("after") ?? ""));
  }

  if (rest === "" && request.method === "PUT") {
    const data = z
      .object({ show: showSchema, revision: z.number().int().positive() })
      .parse(await body(request));

    return json(await podcast.saveShow(data.show, data.revision));
  }

  if (rest === "publish" && request.method === "POST") {
    return json(await podcast.republish(), 202);
  }

  if (rest === "uploads" || rest.startsWith("uploads/")) {
    return uploads(request, env, slug, rest.slice(8), url);
  }

  return legacyEpisodeRoute(request, env, podcast, rest);
}

async function legacyEpisodeRoute(
  request: Request,
  env: Env,
  podcast: ReturnType<Env["PODCASTS"]["getByName"]>,
  rest: string,
) {
  const episode = /^episodes\/([a-f0-9-]{36})$/.exec(rest);

  if (episode && request.method === "GET") {
    return json(await podcast.getEpisode(z.uuid().parse(episode[1])));
  }

  const preview = /^episodes\/([a-f0-9-]{36})\/audio$/.exec(rest);

  if (preview && ["GET", "HEAD"].includes(request.method)) {
    const item = await podcast.getEpisode(z.uuid().parse(preview[1]));

    if (!item.audio) {
      throw new Error("404:This episode has no audio.");
    }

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

  return json({ error: "Not found" }, 404);
}

async function legacyDistributionRoute(
  request: Request,
  podcast: ReturnType<Env["PODCASTS"]["getByName"]>,
  rest: string,
) {
  if (rest === "distribution" && request.method === "GET") {
    return json(await podcast.distributionSnapshot());
  }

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
          z.enum(["submit", "check"]).parse(distribution[2]),
          data.revision,
        ),
      );
    }

    return json({ error: "Method not allowed" }, 405);
  }

  return json({ error: "Not found" }, 404);
}

async function legacyAgentRoute(request: Request, env: Env, url: URL) {
  checkOrigin(request);

  if (!agentAuthorized(request, env)) {
    return json({ error: "Invalid agent key." }, 401);
  }

  const match = /^\/api\/agent\/shows\/([^/]+)\/uploads(?:\/(part|complete))?$/.exec(url.pathname);

  if (!match) {
    return json({ error: "Not found" }, 404);
  }

  const slug = slugSchema.parse(match[1]);

  if (!(await env.DIRECTORY.getByName("directory").exists(slug))) {
    return json({ error: "Podcast not found" }, 404);
  }

  return uploads(request, env, slug, match[2] ?? "", url, true);
}

function domainErrorResponse(request: Request, error: DomainError) {
  const path = new URL(request.url).pathname;

  const value = /^\/api\/(transfers|preview)\//.test(path)
    ? { code: error.code, message: error.message, retryable: error.retryable }
    : error.message;

  const response = json({ error: value }, errorStatus[error.code]);

  if (path.startsWith("/api/transfers/")) {
    response.headers.set("Access-Control-Allow-Origin", "*");
  }

  return response;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const send = async (response: Response) => {
      const path = new URL(request.url).pathname;

      if (response.ok || !/^\/api\/(transfers|preview)\//.test(path)) {
        return response;
      }

      const body = Schema.decodeUnknownOption(
        Schema.Struct({ error: Schema.optionalKey(Schema.Json) }),
      )(
        await response
          .clone()
          .json()
          .catch(() => null),
      ).pipe(Option.getOrNull);

      if (Schema.is(Schema.JsonObject)(body?.error)) {
        return response;
      }

      const code = Match.value(response.status).pipe(
        Match.when(Match.is(401, 403), () => "Forbidden"),
        Match.when(404, () => "NotFound"),
        Match.when(409, () => "Conflict"),
        Match.when(412, () => "Precondition"),
        Match.orElse((status) => (status >= 500 ? "Storage" : "Validation")),
      );

      const result = json(
        {
          error: {
            code,
            message: Schema.is(Schema.String)(body?.error) ? body.error : "Request failed.",
            retryable: response.status >= 500,
          },
        },
        response.status,
      );

      for (const header of ["Content-Range", "Accept-Ranges", "Allow"]) {
        const value = response.headers.get(header);

        if (value) {
          result.headers.set(header, value);
        }
      }

      if (path.startsWith("/api/transfers/")) {
        result.headers.set("Access-Control-Allow-Origin", "*");
      }

      return result;
    };

    try {
      return await send(await route(request, env, ctx));
    } catch (error_) {
      const error = remoteError(error_) ?? error_;

      if (error instanceof DomainError) {
        return send(domainErrorResponse(request, error));
      }

      if (error instanceof ZodError) {
        return send(json({ error: error.issues.map((i) => i.message).join(" ") }, 400));
      }

      if (error instanceof RequestBodyError) {
        return await send(json({ error: error.message }, error.status));
      }

      const known = error instanceof Error && /^(4\d\d):([\s\S]*)$/.exec(error.message);

      if (known) {
        return send(json({ error: known[2] }, Number(known[1])));
      }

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
