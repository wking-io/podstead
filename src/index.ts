import { integrationError } from "./errors";
import { Effect, Cause, Match, Option, Schema } from "effect";
import { handleMcp } from "./mcp";
import { operationRoute, transferRoute, previewRoute, errorStatus } from "./operations";
import { DomainError, remoteError } from "@podstead/contracts";
import { oauthRoute } from "./oauth";
import { cliLogin } from "./cli-login";
import { json, serveObject, RequestBodyError } from "./http";
import worker from "../apps/worker/package.json" with { type: "json" };

export { Directory } from "./directory";

export { Podcast } from "./podcast";

function route(request: Request, env: Env, ctx: ExecutionContext): Effect.Effect<Response, Error> {
  return Effect.gen(function* () {
    const url = new URL(request.url);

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

    if (url.pathname === "/cli/login") {
      return yield* cliLogin(request, env);
    }

    if (url.pathname === "/mcp") {
      return yield* handleMcp(request, env, ctx);
    }

    if (!url.pathname.startsWith("/api/")) {
      return yield* Effect.tryPromise({
        try: () => env.ASSETS.fetch(request),
        catch: integrationError,
      });
    }

    return json({ error: "Not found" }, 404);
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
    version: worker.version,
    mcp: `${url.origin}/mcp`,
    ui: "on-demand task views",
  });

  return request.method === "HEAD" ? new Response(null, { headers: response.headers }) : response;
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

  for (const header of ["Content-Range", "Accept-Ranges", "Allow", "Retry-After"]) {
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
