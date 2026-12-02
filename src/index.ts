import { integrationError } from "./errors";
import { Effect, Cause, Match, Option, Schema } from "effect";
import { handleMcp } from "./mcp";
import { operationRoute, transferRoute, previewRoute, errorStatus } from "./operations";
import { DomainError, remoteError, integer } from "@podstead/contracts";
import { oauthRoute } from "./oauth";
import { body, json, serveObject, RequestBodyError } from "./http";
import { uploads } from "./uploads";
import { distributionUpdateSchema, providerSchema } from "./distribution";
import { agentAuthorized, identity, checkOrigin, localAuth, accessConfigured } from "./auth";
import { publicKey, categories, episodeSchema, showSchema, slugSchema } from "./model";

export { Directory, Podcast } from "./podcast";

function route(request: Request, env: Env, ctx: ExecutionContext): Effect.Effect<Response, Error> {
  return Effect.gen(function* () {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/feedback/")) {
      return json({ error: "Not found" }, 404);
    }

    if (url.pathname === "/" && ["GET", "HEAD"].includes(request.method)) {
      return serviceInformation(request, url);
    }

    if (oauthPath(url.pathname)) {
      return yield* oauthRoute(request, env, ctx);
    }

    if (url.pathname.startsWith("/api/transfers/")) {
      return yield* transferRoute(request, env);
    }

    if (url.pathname.startsWith("/api/preview/")) {
      return yield* previewRoute(request, env);
    }

    if (url.pathname.startsWith("/api/v1/")) {
      return yield* operationRoute(request, env, url.pathname.slice(8));
    }

    if (localMedia(url, env)) {
      return yield* serveObject(request, env.PUBLIC, url.pathname.slice(7));
    }

    if (url.pathname === "/mcp") {
      return yield* handleMcp(request, env, ctx);
    }

    if (url.pathname.startsWith("/api/agent/")) {
      return yield* legacyAgentRoute(request, env, url);
    }

    if (!url.pathname.startsWith("/api/")) {
      return yield* Effect.tryPromise({
        try: () => env.ASSETS.fetch(request),
        catch: integrationError,
      });
    }

    return yield* legacyOwnerRoute(request, env, url);
  });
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
    name: "Podstead",
    version: "0.2.0",
    mcp: `${url.origin}/mcp`,
    ui: "on-demand task views",
  });

  return request.method === "HEAD" ? new Response(null, { headers: response.headers }) : response;
}

function legacyOwnerRoute(request: Request, env: Env, url: URL): Effect.Effect<Response, Error> {
  return Effect.gen(function* () {
    yield* Effect.try({ try: () => checkOrigin(request), catch: integrationError });
    const local = localAuth(request, env);
    const ready = local || accessConfigured(env);

    if (url.pathname === "/api/session") {
      return yield* ownerSession(request, env, local, ready);
    }

    if (!ready) {
      return json({ error: "Cloudflare Access is not configured. See docs/access.md." }, 503);
    }

    if (!(yield* identity(request, env))) {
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

    return yield* legacyShowsRoute(request, env, url);
  });
}

function ownerSession(request: Request, env: Env, local: boolean, ready: boolean) {
  return Effect.gen(function* () {
    if (request.method === "GET") {
      const user = ready ? yield* identity(request, env) : null;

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
  });
}

const legacyShowsRoute = Effect.fn(function* (request: Request, env: Env, url: URL) {
  const directory = env.DIRECTORY.getByName("directory");

  if (url.pathname === "/api/shows") {
    if (request.method === "GET") {
      return json({
        ...(yield* Effect.tryPromise({
          try: () => directory.list(url.searchParams.get("after") ?? ""),
          catch: integrationError,
        })),
        categories,
      });
    }

    if (request.method === "POST") {
      const { slug, title } = yield* Schema.decodeUnknownEffect(
        Schema.Struct({ slug: slugSchema, title: showSchema.fields.title }),
      )(yield* body(request));

      yield* Effect.tryPromise({ try: () => directory.create(slug), catch: integrationError });
      const podcast = env.PODCASTS.getByName(slug);
      yield* Effect.tryPromise({
        try: () => podcast.initialize(slug, title),
        catch: integrationError,
      });

      return json(
        yield* Effect.tryPromise({ try: () => podcast.snapshot(), catch: integrationError }),
        201,
      );
    }
  }

  const match = /^\/api\/shows\/([^/]+)(?:\/(.*))?$/.exec(url.pathname);

  if (!match) {
    return json({ error: "Not found" }, 404);
  }

  const slug = yield* Schema.decodeUnknownEffect(slugSchema)(match[1]);

  if (!(yield* Effect.tryPromise({ try: () => directory.exists(slug), catch: integrationError }))) {
    return json({ error: "Podcast not found" }, 404);
  }

  const podcast = env.PODCASTS.getByName(slug);
  yield* Effect.tryPromise({ try: () => podcast.initialize(slug), catch: integrationError });

  return yield* legacyPodcastRoute(request, env, url, slug, podcast, match[2] ?? "");
});

const legacyPodcastRoute = Effect.fn(function* (
  request: Request,
  env: Env,
  url: URL,
  slug: string,
  podcast: ReturnType<Env["PODCASTS"]["getByName"]>,
  rest: string,
) {
  if (rest === "distribution" || rest.startsWith("distribution/")) {
    return yield* legacyDistributionRoute(request, podcast, rest);
  }

  if (rest === "" && request.method === "GET") {
    return json(
      yield* Effect.tryPromise({
        try: () => podcast.snapshot(url.searchParams.get("after") ?? ""),
        catch: integrationError,
      }),
    );
  }

  if (rest === "" && request.method === "PUT") {
    const data = yield* Schema.decodeUnknownEffect(
      Schema.Struct({ show: showSchema, revision: integer(1) }),
    )(yield* body(request));

    return json(
      yield* Effect.tryPromise({
        try: () => podcast.saveShow(data.show, data.revision),
        catch: integrationError,
      }),
    );
  }

  if (rest === "publish" && request.method === "POST") {
    return json(
      yield* Effect.tryPromise({ try: () => podcast.republish(), catch: integrationError }),
      202,
    );
  }

  if (rest === "uploads" || rest.startsWith("uploads/")) {
    return yield* uploads(request, env, slug, rest.slice(8), url);
  }

  return yield* legacyEpisodeRoute(request, env, podcast, rest);
});

const LegacyId = Schema.String.check(Schema.isUUID());

const legacyEpisodeRoute = Effect.fn(function* (
  request: Request,
  env: Env,
  podcast: ReturnType<Env["PODCASTS"]["getByName"]>,
  rest: string,
) {
  const episode = /^episodes\/([a-f0-9-]{36})$/.exec(rest);

  if (episode && request.method === "GET") {
    const id = yield* Schema.decodeUnknownEffect(LegacyId)(episode[1]);

    return json(
      yield* Effect.tryPromise({ try: () => podcast.getEpisode(id), catch: integrationError }),
    );
  }

  const preview = /^episodes\/([a-f0-9-]{36})\/audio$/.exec(rest);

  if (preview && ["GET", "HEAD"].includes(request.method)) {
    const id = yield* Schema.decodeUnknownEffect(LegacyId)(preview[1]);

    const item = yield* Effect.tryPromise({
      try: () => podcast.getEpisode(id),
      catch: integrationError,
    });

    if (!item.audio) {
      return json({ error: "This episode has no audio." }, 404);
    }

    const key = item.audio.key;

    const privateCopy = yield* Effect.tryPromise({
      try: () => env.PRIVATE.head(key),
      catch: integrationError,
    });

    return yield* serveObject(
      request,
      privateCopy ? env.PRIVATE : env.PUBLIC,
      privateCopy ? key : publicKey(key),
      true,
    );
  }

  if (episode && request.method === "PUT") {
    const id = yield* Schema.decodeUnknownEffect(LegacyId)(episode[1]);

    const data = yield* Schema.decodeUnknownEffect(
      Schema.Struct({ episode: episodeSchema, revision: integer() }),
    )(yield* body(request));

    return json(
      yield* Effect.tryPromise({
        try: () => podcast.saveEpisode(id, data.episode, data.revision),
        catch: integrationError,
      }),
    );
  }

  return json({ error: "Not found" }, 404);
});

const legacyDistributionRoute = Effect.fn(function* (
  request: Request,
  podcast: ReturnType<Env["PODCASTS"]["getByName"]>,
  rest: string,
) {
  if (rest === "distribution" && request.method === "GET") {
    return json(
      yield* Effect.tryPromise({
        try: () => podcast.distributionSnapshot(),
        catch: integrationError,
      }),
    );
  }

  const distribution = /^distribution\/([^/]+)(?:\/(submit|check))?$/.exec(rest);

  if (!distribution) {
    return json({ error: "Not found" }, 404);
  }

  const provider = yield* Schema.decodeUnknownEffect(providerSchema)(distribution[1]);

  if (!distribution[2] && request.method === "PUT") {
    const data = yield* Schema.decodeUnknownEffect(
      Schema.Struct({ record: distributionUpdateSchema, revision: integer() }),
      { onExcessProperty: "error" },
    )(yield* body(request));

    return json(
      yield* Effect.tryPromise({
        try: () => podcast.saveDistribution(provider, data.record, data.revision),
        catch: integrationError,
      }),
    );
  }

  if (distribution[2] && request.method === "POST") {
    const data = yield* Schema.decodeUnknownEffect(Schema.Struct({ revision: integer() }), {
      onExcessProperty: "error",
    })(yield* body(request));

    const action = yield* Schema.decodeUnknownEffect(Schema.Literals(["submit", "check"]))(
      distribution[2],
    );

    return json(
      yield* Effect.tryPromise({
        try: () => podcast.runDistributionAction(provider, action, data.revision),
        catch: integrationError,
      }),
    );
  }

  return json({ error: "Method not allowed" }, 405);
});

const legacyAgentRoute = Effect.fn(function* (request: Request, env: Env, url: URL) {
  yield* Effect.try({ try: () => checkOrigin(request), catch: integrationError });

  if (!agentAuthorized(request, env)) {
    return json({ error: "Invalid agent key." }, 401);
  }

  const match = /^\/api\/agent\/shows\/([^/]+)\/uploads(?:\/(part|complete))?$/.exec(url.pathname);

  if (!match) {
    return json({ error: "Not found" }, 404);
  }

  const slug = yield* Schema.decodeUnknownEffect(slugSchema)(match[1]);

  if (
    !(yield* Effect.tryPromise({
      try: () => env.DIRECTORY.getByName("directory").exists(slug),
      catch: integrationError,
    }))
  ) {
    return json({ error: "Podcast not found" }, 404);
  }

  return yield* uploads(request, env, slug, match[2] ?? "", url, true);
});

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

const sendResponse = Effect.fn(function* (request: Request, response: Response) {
  const path = new URL(request.url).pathname;

  if (response.ok || !/^\/api\/(transfers|preview)\//.test(path)) {
    return response;
  }

  const value = yield* Effect.tryPromise({
    try: () => response.clone().json(),
    catch: integrationError,
  }).pipe(Effect.catch(() => Effect.succeed(null)));

  const data = Schema.decodeUnknownOption(
    Schema.Struct({ error: Schema.optionalKey(Schema.Json) }),
  )(value).pipe(Option.getOrNull);

  if (Schema.is(Schema.JsonObject)(data?.error)) {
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
        message: Schema.is(Schema.String)(data?.error) ? data.error : "Request failed.",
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
});

function errorResponse(request: Request, cause: unknown) {
  const error = remoteError(cause) ?? cause;

  if (error instanceof DomainError) {
    return domainErrorResponse(request, error);
  }

  if (Schema.isSchemaError(error)) {
    return json({ error: error.message }, 400);
  }

  if (error instanceof RequestBodyError) {
    return json({ error: error.message }, error.status);
  }

  const known = error instanceof Error && /^(4\d\d):([\s\S]*)$/.exec(error.message);

  if (known) {
    return json({ error: known[2] }, Number(known[1]));
  }

  console.error(
    JSON.stringify({
      event: "request_failed",
      message: error instanceof Error ? error.message : "Unknown error",
    }),
  );

  return json({ error: "The request could not be completed. Please retry." }, 500);
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return Effect.runPromise(
      route(request, env, ctx).pipe(
        Effect.catchCause((cause) =>
          Effect.sync(() => errorResponse(request, Cause.squash(cause))),
        ),
        Effect.flatMap((response) => sendResponse(request, response)),
      ),
    );
  },
} satisfies ExportedHandler<Env>;
