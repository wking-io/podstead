import type { Actor } from "@podstead/contracts";
import { allowed, authorize } from "@podstead/core";
import { integrationError } from "./errors";
import { rpc } from "./rpc";
import { Effect, Option, Schema } from "effect";
import {
  OAuthAuthorizationServer,
  AuthorizationError,
  CimdFetchError,
} from "@cloudflare/workers-oauth-provider";
import { capabilities, defaultAgentCapabilities, Capability } from "@podstead/contracts";
import { transitionConsent } from "./consent-state";
import type { Consent } from "./consent-state";
import { identity, checkOrigin } from "./auth";
import { escape } from "./render";
import { json, readBytes } from "./http";
import { tokenHash } from "./grants";

export { transitionConsent } from "./consent-state";

export type { Consent } from "./consent-state";

export type ConsentPageModel = {
  clientName: string;
  clientDomain?: string;
  redirectHost: string;
  redirectIsLoopback: boolean;
  handle: string;
  shows: ReadonlyArray<{ slug: string }>;
  capabilities: ReadonlyArray<Capability>;
  selectedShows?: ReadonlyArray<string>;
  selectedCapabilities?: ReadonlyArray<Capability>;
  error?: string;
};

const grantMetadataSchema = Schema.Struct({ grantId: Schema.String });

export function revokeOAuthGrants(
  env: Env,
  userId: string,
  grantIds: ReadonlySet<string>,
): Effect.Effect<void, Error> {
  return Effect.gen(function* () {
    if (!env.OAUTH_KV || !grantIds.size) {
      return;
    }

    const api = oauthServer("https://podstead.internal").getOAuthApi(env);
    let cursor: string | undefined;

    do {
      const page = yield* Effect.tryPromise({
        try: () => api.listUserGrants(userId, cursor ? { cursor } : undefined),
        catch: integrationError,
      });

      for (const item of page.items) {
        const meta = Schema.decodeUnknownOption(grantMetadataSchema)(item.metadata);

        if (Option.isSome(meta) && grantIds.has(meta.value.grantId)) {
          yield* Effect.tryPromise({
            try: () => api.revokeGrant(item.id, userId),
            catch: integrationError,
          });
        }
      }

      cursor = page.cursor;
    } while (cursor);
  });
}

export function oauthServer(origin: string) {
  return new OAuthAuthorizationServer<Env>({
    issuer: origin,
    resources: [`${origin}/mcp`],
    defaultResource: `${origin}/mcp`,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    scopesSupported: ["podstead", "offline_access"],
    accessTokenTTL: 3600,
    refreshTokenTTL: 2_592_000,
    clientIdMetadataDocumentEnabled: false,
  });
}

export function oauthActor(request: Request, env: Env, token: string) {
  return Effect.gen(function* () {
    const origin = new URL(request.url).origin;

    if (!env.OAUTH_KV) {
      return null;
    }

    const valid = yield* Effect.tryPromise({
      try: () =>
        oauthServer(origin).validateToken<{
          principal?: string;
        }>(`${origin}/mcp`, token, env),
      catch: integrationError,
    });

    if (
      !valid ||
      !valid.scope.includes("podstead") ||
      !Schema.is(Schema.String)(valid.props.principal)
    ) {
      return null;
    }

    const principal = valid.props.principal;

    return yield* Effect.tryPromise({
      try: () => env.DIRECTORY.getByName("directory").principal(principal),
      catch: integrationError,
    });
  });
}

export const oauthRoute = Effect.fn(function* (request: Request, env: Env, ctx: ExecutionContext) {
  const url = new URL(request.url);
  const server = oauthServer(url.origin);

  if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
    return json({
      resource: `${url.origin}/mcp`,
      authorization_servers: [url.origin],
      scopes_supported: ["podstead"],
    });
  }

  if (url.pathname !== "/authorize") {
    return yield* Effect.tryPromise({
      try: () => server.fetch(request, env, ctx),
      catch: integrationError,
    });
  }

  const user = yield* identity(request, env);

  if (!user) {
    return new Response("Sign in through Cloudflare Access to authorize this connection.", {
      status: 401,
    });
  }

  const actor = yield* Effect.tryPromise({
    try: () => Promise.resolve(env.DIRECTORY.getByName("directory").session(user.email)),
    catch: integrationError,
  });

  if (!actor) {
    return new Response("Ask the podcast owner to add your email as a collaborator.", {
      status: 403,
    });
  }

  const api = server.getOAuthApi(env);

  return yield* authorizeConsent(request, env, api, user.email, actor).pipe(
    Effect.catch((error) =>
      error instanceof AuthorizationError || error instanceof CimdFetchError
        ? Effect.succeed(
            new Response(
              "Authorization request expired, invalid, or could not be verified. Restart connection.",
              { status: 400 },
            ),
          )
        : Effect.fail(error),
    ),
  );
});

const authorizeConsent = Effect.fn(function* (
  request: Request,
  env: Env,
  api: ConsentApi,
  email: string,
  actor: Actor,
) {
  if (request.method === "GET") {
    return yield* consentPage(request, env, api, actor);
  }

  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  yield* Effect.try({ try: () => checkOrigin(request), catch: integrationError });

  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return new Response("Origin required", { status: 403 });
  }

  const form = yield* consentForm(request);

  if ("status" in form) {
    return form;
  }

  return yield* completeConsent(request, env, api, form, email, actor);
});

export function renderConsentPage(model: ConsentPageModel): string {
  const checkedShows = new Set(model.selectedShows ?? []);
  const checkedCapabilities = new Set(model.selectedCapabilities ?? defaultAgentCapabilities);

  return `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect to Podstead</title><main><h1>Allow ${escape(model.clientName)} to use Podstead?</h1><p>${model.clientDomain ? `Client domain: ${escape(model.clientDomain)}` : "This client name is self-reported."}</p><p>Authorization returns to <strong>${escape(model.redirectHost)}</strong>.</p>${model.redirectIsLoopback ? "<p>Only continue if you started signing in from this local app.</p>" : ""}${model.error ? `<p role="alert">${escape(model.error)}</p>` : ""}<form method="post"><input type="hidden" name="handle" value="${escape(model.handle)}"><fieldset><legend>Podcasts this connection can access</legend>${model.shows.map((s) => `<label><input type="checkbox" name="show" value="${escape(s.slug)}" ${checkedShows.has(s.slug) ? "checked" : ""}>${escape(s.slug)}</label><br>`).join("")}</fieldset><fieldset><legend>Capabilities (publishing disabled by default)</legend>${model.capabilities
    .map(
      (c) =>
        `<label><input type="checkbox" name="capability" value="${c}" ${checkedCapabilities.has(c) ? "checked" : ""}>${c}</label><br>`,
    )
    .join(
      "",
    )}</fieldset><p>Podcast creation permits new shows with private editing access; it does not grant publication on them. Accepted schedules survive credential revocation. Cancel them explicitly.</p><button name="decision" value="approve">Allow selected access</button> <button name="decision" value="deny">Deny</button></form></main></html>`;
}

function consentPage(
  request: Request,
  env: Env,
  api: ReturnType<ReturnType<typeof oauthServer>["getOAuthApi"]>,
  actor: Actor,
) {
  return Effect.gen(function* () {
    const auth = yield* Effect.tryPromise({
      try: () => api.parseAuthRequest(request),
      catch: integrationError,
    });

    const details = yield* Effect.tryPromise({
      try: () => api.describeConsent(auth),
      catch: integrationError,
    });

    const consent = yield* Effect.tryPromise({
      try: () => api.beginConsent(auth),
      catch: integrationError,
    });

    const shows: Array<{
      slug: string;
    }> = [];

    let after = "";

    do {
      const page = yield* rpc(() => env.DIRECTORY.getByName("directory").list(after));

      shows.push(
        ...page.items.filter((show) => allowed(actor, "podcasts:read", show.slug, Date.now())),
      );
      after = page.next ?? "";
    } while (after);

    const availableCapabilities = capabilities.filter(
      (c) => c !== "grants:manage" && allowed(actor, c, undefined, Date.now()),
    );

    consent.headers.set("Content-Type", "text/html; charset=utf-8");

    return new Response(
      renderConsentPage({
        clientName: details.clientName,
        clientDomain: details.clientDomain,
        redirectHost: details.redirectHost,
        redirectIsLoopback: details.redirectIsLoopback,
        handle: consent.handle,
        shows,
        capabilities: availableCapabilities,
      }),
      { headers: consent.headers },
    );
  });
}

const consentForm = Effect.fn(function* (request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > 16_384) {
    return new Response("Form too large", { status: 413 });
  }

  if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
    return new Response("Use an encoded consent form", { status: 400 });
  }

  return yield* readBytes(request.body, 16_384).pipe(
    Effect.map((bytes) => new URLSearchParams(bytes ? new TextDecoder().decode(bytes) : "")),
    Effect.catch((error) =>
      error instanceof RangeError
        ? Effect.succeed(new Response("Form too large", { status: 413 }))
        : Effect.fail(error),
    ),
  );
});

type ConsentApi = ReturnType<ReturnType<typeof oauthServer>["getOAuthApi"]>;

function issueConsent(
  state: Consent,
  api: ConsentApi,
  directory: ReturnType<Env["DIRECTORY"]["getByName"]>,
  input: {
    shows: Array<string>;
    capabilities: Array<Capability>;
    handle: string;
    email: string;
  },
): Effect.Effect<Response, Error> {
  return Effect.gen(function* () {
    switch (state.phase) {
      case "approved": {
        const credential = yield* Effect.tryPromise({
          try: () =>
            directory.connectionGrant(
              {
                shows: input.shows,
                capabilities: input.capabilities,
                expiresAt: null,
                idempotencyKey: tokenHash(input.handle),
              },
              input.email,
            ),
          catch: integrationError,
        });

        return yield* issueConsent(
          transitionConsent(state, { type: "granted", grant: credential.grant }),
          api,
          directory,
          input,
        );
      }

      case "granted": {
        const completed = yield* Effect.tryPromise({
          try: () =>
            api.completeAuthorization({
              request: state.approval.request,
              userId: input.email,
              metadata: { grantId: state.grant.id },
              scope: state.approval.request.scope,
              props: { principal: state.grant.principal },
            }),
          catch: integrationError,
        }).pipe(
          Effect.onError(() =>
            rpc(() =>
              directory.revokeGrant(
                { id: state.grant.id, idempotencyKey: tokenHash(`cleanup:${input.handle}`) },
                input.email,
              ),
            ).pipe(Effect.ignore),
          ),
        );

        state.approval.headers.set("Location", completed.redirectTo);

        return yield* issueConsent(
          transitionConsent(state, { type: "redirected", headers: state.approval.headers }),
          api,
          directory,
          input,
        );
      }

      case "redirected":
      case "denied":
        return new Response(null, { status: 302, headers: state.headers });
      case "reviewing":
        return yield* Effect.fail(
          new Error("Consent must be approved before issuing a credential."),
        );
    }
  });
}

function completeConsent(
  request: Request,
  env: Env,
  api: ReturnType<ReturnType<typeof oauthServer>["getOAuthApi"]>,
  form: URLSearchParams,
  email: string,
  actor: Actor,
) {
  return Effect.gen(function* () {
    const handle = String(form.get("handle") ?? "");

    if (form.get("decision") !== "approve") {
      const denied = yield* Effect.tryPromise({
        try: () => api.denyConsent(request, handle),
        catch: integrationError,
      });

      const state = transitionConsent(
        { phase: "reviewing" },
        { type: "denied", headers: denied.headers },
      );

      return yield* issueConsent(state, api, env.DIRECTORY.getByName("directory"), {
        shows: [],
        capabilities: [],
        handle,
        email,
      });
    }

    const shows = form.getAll("show").map(String);

    const selected = form
      .getAll("capability")
      .map(String)
      .filter((c): c is Capability => Schema.is(Capability)(c) && c !== "grants:manage");

    if (!selected.length) {
      return new Response("Choose at least one capability.", { status: 400 });
    }

    if (!shows.length && !selected.includes("podcasts:create")) {
      return new Response("Choose at least one podcast.", { status: 400 });
    }

    for (const slug of shows) {
      yield* Effect.try({
        try: () => authorize(actor, "podcasts:read", slug, Date.now()),
        catch: integrationError,
      });

      if (
        !(yield* Effect.tryPromise({
          try: () => env.DIRECTORY.getByName("directory").exists(slug),
          catch: integrationError,
        }))
      ) {
        return new Response("Unknown podcast.", { status: 400 });
      }
    }

    yield* Effect.try({
      try: () => {
        for (const capability of selected) {
          if (!shows.length) {
            authorize(actor, capability, undefined, Date.now());
          }

          for (const slug of shows) {
            authorize(actor, capability, slug, Date.now());
          }
        }
      },
      catch: integrationError,
    });

    const approved = transitionConsent(
      { phase: "reviewing" },
      {
        type: "approved",
        approval: yield* Effect.tryPromise({
          try: () => api.approveConsent(request, handle),
          catch: integrationError,
        }),
      },
    );

    return yield* issueConsent(approved, api, env.DIRECTORY.getByName("directory"), {
      shows,
      capabilities: selected,
      handle,
      email,
    });
  });
}
