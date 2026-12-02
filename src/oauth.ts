import { Schema } from "effect";
import {
  OAuthAuthorizationServer,
  AuthorizationError,
  CimdFetchError,
} from "@cloudflare/workers-oauth-provider";
import { capabilities, defaultAgentCapabilities, Capability } from "@podstead/contracts";
import type { Actor } from "@podstead/contracts";
import { allowed, authorize } from "@podstead/core";
import { transitionConsent } from "./consent-state";
import type { Consent } from "./consent-state";

import { identity, checkOrigin } from "./auth";
import { escape } from "./render";
import { json, readBytes } from "./http";
import { tokenHash } from "./grants";

export { transitionConsent } from "./consent-state";

export type { Consent } from "./consent-state";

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

export async function oauthActor(request: Request, env: Env, token: string) {
  const origin = new URL(request.url).origin;

  if (!env.OAUTH_KV) {
    return null;
  }

  const valid = await oauthServer(origin).validateToken<{ principal?: string }>(
    `${origin}/mcp`,
    token,
    env,
  );

  if (
    !valid ||
    !valid.scope.includes("podstead") ||
    !Schema.is(Schema.String)(valid.props.principal)
  ) {
    return null;
  }

  return env.DIRECTORY.getByName("directory").principal(valid.props.principal);
}

export async function oauthRoute(request: Request, env: Env, ctx: ExecutionContext) {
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
    return server.fetch(request, env, ctx);
  }

  const user = await identity(request, env);

  if (!user) {
    return new Response("Sign in through Cloudflare Access to authorize this connection.", {
      status: 401,
    });
  }

  const actor = await env.DIRECTORY.getByName("directory").session(user.email);

  if (!actor) {
    return new Response("Ask the podcast owner to add your email as a collaborator.", {
      status: 403,
    });
  }

  const api = server.getOAuthApi(env);

  try {
    if (request.method === "GET") {
      return await consentPage(request, env, api, actor);
    }

    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    checkOrigin(request);

    if (request.headers.get("origin") !== url.origin) {
      return new Response("Origin required", { status: 403 });
    }

    const form = await consentForm(request);

    if ("status" in form) {
      return form;
    }

    return await completeConsent(request, env, api, form, user.email, actor);
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof CimdFetchError) {
      return new Response(
        "Authorization request expired, invalid, or could not be verified. Restart connection.",
        { status: 400 },
      );
    }

    throw error;
  }
}

async function consentPage(
  request: Request,
  env: Env,
  api: ReturnType<ReturnType<typeof oauthServer>["getOAuthApi"]>,
  actor: Actor,
) {
  const auth = await api.parseAuthRequest(request);
  const details = await api.describeConsent(auth);
  const consent = await api.beginConsent(auth);
  const shows: Array<{ slug: string }> = [];
  let after = "";

  do {
    const page = await env.DIRECTORY.getByName("directory").list(after);
    shows.push(
      ...page.items.filter((show) => allowed(actor, "podcasts:read", show.slug, Date.now())),
    );
    after = page.next ?? "";
  } while (after);

  consent.headers.set("Content-Type", "text/html; charset=utf-8");

  return new Response(
    `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect to Podstead</title><main><h1>Allow ${escape(details.clientName)} to use Podstead?</h1><p>${details.clientDomain ? `Client domain: ${escape(details.clientDomain)}` : "This client name is self-reported."}</p><p>Authorization returns to <strong>${escape(details.redirectHost)}</strong>.</p>${details.redirectIsLoopback ? "<p>Only continue if you started signing in from this local app.</p>" : ""}<form method="post"><input type="hidden" name="handle" value="${escape(consent.handle)}"><fieldset><legend>Podcasts this connection can access</legend>${shows.map((s) => `<label><input type="checkbox" name="show" value="${escape(s.slug)}">${escape(s.slug)}</label><br>`).join("")}</fieldset><fieldset><legend>Capabilities (publishing disabled by default)</legend>${capabilities
      .filter((c) => c !== "grants:manage" && allowed(actor, c, undefined, Date.now()))
      .map(
        (c) =>
          `<label><input type="checkbox" name="capability" value="${c}" ${defaultAgentCapabilities.includes(c) ? "checked" : ""}>${c}</label><br>`,
      )
      .join(
        "",
      )}</fieldset><p>Podcast creation permits new shows with private editing access; it does not grant publication on them. Accepted schedules survive credential revocation. Cancel them explicitly.</p><button name="decision" value="approve">Allow selected access</button> <button name="decision" value="deny">Deny</button></form></main></html>`,
    { headers: consent.headers },
  );
}

async function consentForm(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > 16_384) {
    return new Response("Form too large", { status: 413 });
  }

  if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
    return new Response("Use an encoded consent form", { status: 400 });
  }

  try {
    const bytes = await readBytes(request.body, 16_384);

    return new URLSearchParams(bytes ? new TextDecoder().decode(bytes) : "");
  } catch (error) {
    if (error instanceof RangeError) {
      return new Response("Form too large", { status: 413 });
    }

    throw error;
  }
}

type ConsentApi = ReturnType<ReturnType<typeof oauthServer>["getOAuthApi"]>;

async function issueConsent(
  state: Consent,
  api: ConsentApi,
  directory: ReturnType<Env["DIRECTORY"]["getByName"]>,
  input: { shows: Array<string>; capabilities: Array<Capability>; handle: string; email: string },
): Promise<Response> {
  switch (state.phase) {
    case "approved": {
      const credential = await directory.connectionGrant(
        {
          shows: input.shows,
          capabilities: input.capabilities,
          expiresAt: null,
          idempotencyKey: tokenHash(input.handle),
        },
        input.email,
      );

      return issueConsent(
        transitionConsent(state, { type: "granted", grant: credential.grant }),
        api,
        directory,
        input,
      );
    }

    case "granted": {
      const completed = await api.completeAuthorization({
        request: state.approval.request,
        userId: input.email,
        metadata: { grantId: state.grant.id },
        scope: state.approval.request.scope,
        props: { principal: state.grant.principal },
      });

      state.approval.headers.set("Location", completed.redirectTo);

      return issueConsent(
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
      throw new Error("Consent must be approved before issuing a credential.");
  }
}

async function completeConsent(
  request: Request,
  env: Env,
  api: ReturnType<ReturnType<typeof oauthServer>["getOAuthApi"]>,
  form: URLSearchParams,
  email: string,
  actor: Actor,
) {
  const handle = String(form.get("handle") ?? "");

  if (form.get("decision") !== "approve") {
    const denied = await api.denyConsent(request, handle);

    const state = transitionConsent(
      { phase: "reviewing" },
      { type: "denied", headers: denied.headers },
    );

    return issueConsent(state, api, env.DIRECTORY.getByName("directory"), {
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

  if (!shows.length && !selected.includes("podcasts:create")) {
    return new Response("Choose at least one podcast.", { status: 400 });
  }

  for (const slug of shows) {
    authorize(actor, "podcasts:read", slug, Date.now());

    if (!(await env.DIRECTORY.getByName("directory").exists(slug))) {
      return new Response("Unknown podcast.", { status: 400 });
    }
  }

  for (const capability of selected) {
    if (!shows.length) {
      authorize(actor, capability, undefined, Date.now());
    }

    for (const slug of shows) {
      authorize(actor, capability, slug, Date.now());
    }
  }

  const approved = transitionConsent(
    { phase: "reviewing" },
    {
      type: "approved",
      approval: await api.approveConsent(request, handle),
    },
  );

  return issueConsent(approved, api, env.DIRECTORY.getByName("directory"), {
    shows,
    capabilities: selected,
    handle,
    email,
  });
}
