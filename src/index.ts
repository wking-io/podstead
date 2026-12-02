import { Match, Option, Schema } from "effect";
import { handleMcp } from "./mcp";
import { operationRoute, transferRoute, previewRoute, errorStatus } from "./operations";
import { DomainError, remoteError } from "@podstead/contracts";
import { oauthRoute } from "./oauth";
import { json, serveObject, RequestBodyError } from "./http";
import { ZodError } from "zod";

export { Directory, Podcast } from "./podcast";

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);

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

  if (!url.pathname.startsWith("/api/")) {
    return env.ASSETS.fetch(request);
  }

  return json({ error: "Not found" }, 404);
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
    version: "0.1.0",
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
