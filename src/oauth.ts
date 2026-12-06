import type { Actor } from "@podstead/contracts";
import { allowed, authorize, readableShows, seesAllShows } from "@podstead/core";
import { integrationError } from "./errors";
import { rpc } from "./rpc";
import { Effect, Option, Schema } from "effect";
import {
  OAuthAuthorizationServer,
  AuthorizationError,
  CimdFetchError,
} from "@cloudflare/workers-oauth-provider";
import { capabilities, Capability } from "@podstead/contracts";
import { transitionConsent } from "./consent-state";
import type { Consent } from "./consent-state";
import { identity, checkOrigin } from "./auth";
import { renderConsentPage, renderSessionConsentPage } from "./consent-page";
import { agentMode } from "./publishing";
import { json, readBytes } from "./http";
import { tokenHash } from "./grants";

export { transitionConsent } from "./consent-state";

const grantMetadataSchema = Schema.Struct({ grantId: Schema.String });

export const sessionScope = "podstead:session";

const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);

const isLoopbackRedirect = (uri: string) => {
  const url = URL.parse(uri);

  return url !== null && url.protocol === "http:" && loopbackHosts.has(url.hostname);
};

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

function oauthServer(origin: string) {
  return new OAuthAuthorizationServer<Env>({
    issuer: origin,
    resources: [`${origin}/mcp`],
    defaultResource: `${origin}/mcp`,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    scopesSupported: ["podstead", sessionScope, "offline_access"],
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
          session?: string;
        }>(`${origin}/mcp`, token, env),
      catch: integrationError,
    });

    if (!valid || !valid.scope.includes("podstead")) {
      return null;
    }

    const session = valid.props.session;

    if (valid.scope.includes(sessionScope) && Schema.is(Schema.String)(session)) {
      return yield* Effect.tryPromise({
        try: () => Promise.resolve(env.DIRECTORY.getByName("directory").session(session)),
        catch: integrationError,
      });
    }

    if (!Schema.is(Schema.String)(valid.props.principal)) {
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
    return new Response(
      `You're signed in as ${user.email}, which isn't this studio's owner or a collaborator. Sign in with the owner's account, or ask the owner to add ${user.email} as a collaborator.`,
      { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }

  const api = server.getOAuthApi(env);

  return yield* authorizeConsent(request, env, api, user.email, actor).pipe(
    Effect.catch((error) =>
      error instanceof AuthorizationError || error instanceof CimdFetchError
        ? Effect.succeed(
            new Response(
              "This connection request expired or could not be checked. Start connecting again from your app.",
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

function consentOptions(env: Env, actor: Actor) {
  return Effect.gen(function* () {
    const directory = env.DIRECTORY.getByName("directory");
    const shows: Array<{ slug: string }> = [];
    let after = "";

    if (seesAllShows(actor)) {
      do {
        const page = yield* rpc(() => directory.list(after));
        shows.push(...page.items);
        after = page.next ?? "";
      } while (after);
    } else {
      const slugs = readableShows(actor);

      do {
        const page = yield* rpc(() => directory.listForShows(slugs, after));
        shows.push(...page.items);
        after = page.next ?? "";
      } while (after);
    }

    const availableCapabilities = capabilities.filter(
      (c) => c !== "grants:manage" && allowed(actor, c, undefined, Date.now()),
    );

    return {
      shows,
      capabilities: availableCapabilities,
      offerAllShows: actor.kind === "owner",
      mode: yield* agentMode(env),
    };
  });
}

function consentValidationError(
  request: Request,
  env: Env,
  api: ConsentApi,
  actor: Actor,
  input: {
    handle: string;
    selectedShows: ReadonlyArray<string>;
    selectedCapabilities: ReadonlyArray<Capability>;
    selectedAllShows: boolean;
    error: string;
  },
) {
  return Effect.gen(function* () {
    if (!new URL(request.url).searchParams.has("client_id")) {
      return new Response(input.error, { status: 400 });
    }

    const details = yield* Effect.tryPromise({
      try: async () => api.describeConsent(await api.parseAuthRequest(request)),
      catch: integrationError,
    }).pipe(Effect.catch(() => Effect.succeed(null)));

    if (!details) {
      return new Response(input.error, { status: 400 });
    }

    const options = yield* consentOptions(env, actor);

    return new Response(
      renderConsentPage({
        clientName: details.clientName,
        clientDomain: details.clientDomain,
        redirectHost: details.redirectHost,
        redirectIsLoopback: details.redirectIsLoopback,
        handle: input.handle,
        shows: options.shows,
        capabilities: options.capabilities,
        selectedShows: input.selectedShows,
        selectedCapabilities: input.selectedCapabilities,
        selectedAllShows: input.selectedAllShows,
        offerAllShows: options.offerAllShows,
        agentPublishing: options.mode,
        error: input.error,
      }),
      { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  });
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

    consent.headers.set("Content-Type", "text/html; charset=utf-8");

    if (details.scope.includes(sessionScope)) {
      return details.redirectIsLoopback
        ? new Response(
            renderSessionConsentPage({
              clientName: details.clientName,
              redirectHost: details.redirectHost,
              handle: consent.handle,
              email: actor.id,
            }),
            { headers: consent.headers },
          )
        : new Response("Command-line sign-in must return to this computer.", { status: 400 });
    }

    const options = yield* consentOptions(env, actor);

    return new Response(
      renderConsentPage({
        clientName: details.clientName,
        clientDomain: details.clientDomain,
        redirectHost: details.redirectHost,
        redirectIsLoopback: details.redirectIsLoopback,
        handle: consent.handle,
        shows: options.shows,
        capabilities: options.capabilities,
        offerAllShows: options.offerAllShows,
        agentPublishing: options.mode,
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
    allShows?: boolean;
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
                allShows: input.allShows === true,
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

    if (form.get("session") === "1") {
      return yield* completeSession(request, api, handle, email);
    }

    const allShows = form.get("allShows") === "1" && actor.kind === "owner";
    const shows = allShows ? [] : form.getAll("show").map(String);

    const selected = form
      .getAll("capability")
      .map(String)
      .filter((c): c is Capability => Schema.is(Capability)(c) && c !== "grants:manage");

    if (!selected.length) {
      return yield* consentValidationError(request, env, api, actor, {
        handle,
        selectedShows: shows,
        selectedCapabilities: selected,
        selectedAllShows: allShows,
        error: "Choose at least one permission.",
      });
    }

    if (!allShows && !shows.length && !selected.includes("podcasts:create")) {
      return yield* consentValidationError(request, env, api, actor, {
        handle,
        selectedShows: shows,
        selectedCapabilities: selected,
        selectedAllShows: allShows,
        error: "Choose at least one podcast.",
      });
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
        return yield* consentValidationError(request, env, api, actor, {
          handle,
          selectedShows: shows,
          selectedCapabilities: selected,
          selectedAllShows: allShows,
          error: "One of the selected podcasts no longer exists. Choose again.",
        });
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
      allShows,
      capabilities: selected,
      handle,
      email,
    });
  });
}

const completeSession = Effect.fn(function* (
  request: Request,
  api: ConsentApi,
  handle: string,
  email: string,
) {
  const approval = yield* Effect.tryPromise({
    try: () => api.approveConsent(request, handle),
    catch: integrationError,
  });

  if (
    !approval.request.scope.includes(sessionScope) ||
    !isLoopbackRedirect(approval.request.redirectUri)
  ) {
    return new Response("This sign-in request is not a command-line sign-in.", { status: 400 });
  }

  const completed = yield* Effect.tryPromise({
    try: () =>
      api.completeAuthorization({
        request: approval.request,
        userId: email,
        metadata: { session: true },
        scope: approval.request.scope,
        props: { session: email },
      }),
    catch: integrationError,
  });

  approval.headers.set("Location", completed.redirectTo);

  return new Response(null, { status: 302, headers: approval.headers });
});
