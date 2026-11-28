import { Schema } from "effect";
import {
  OAuthAuthorizationServer,
  AuthorizationError,
  CimdFetchError,
} from "@cloudflare/workers-oauth-provider";
import { capabilities, defaultAgentCapabilities, Capability } from "@r2cast/contracts";
import { identity, checkOrigin } from "./auth";
import { escape } from "./render";
import { json } from "./http";
import { tokenHash } from "./grants";

export function oauthServer(origin: string) {
  return new OAuthAuthorizationServer<Env>({
    issuer: origin,
    resources: [`${origin}/mcp`],
    defaultResource: `${origin}/mcp`,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    scopesSupported: ["r2cast", "offline_access"],
    accessTokenTTL: 3600,
    refreshTokenTTL: 2592000,
    clientIdMetadataDocumentEnabled: false,
  });
}

export async function oauthActor(request: Request, env: Env, token: string) {
  const origin = new URL(request.url).origin;

  if (!env.OAUTH_KV) return null;

  const valid = await oauthServer(origin).validateToken<{ principal?: string }>(
    `${origin}/mcp`,
    token,
    env,
  );

  if (!valid || !valid.scope.includes("r2cast") || !Schema.is(Schema.String)(valid.props.principal))
    return null;

  return env.DIRECTORY.getByName("directory").principal(valid.props.principal);
}

export async function oauthRoute(request: Request, env: Env, ctx: ExecutionContext) {
  const url = new URL(request.url);
  const server = oauthServer(url.origin);

  if (url.pathname.startsWith("/.well-known/oauth-protected-resource"))
    return json({
      resource: `${url.origin}/mcp`,
      authorization_servers: [url.origin],
      scopes_supported: ["r2cast"],
    });

  if (url.pathname !== "/authorize") return server.fetch(request, env, ctx);
  const user = await identity(request, env);

  if (!user)
    return new Response("Sign in through Cloudflare Access to authorize this connection.", {
      status: 401,
    });
  const api = server.getOAuthApi(env);

  try {
    if (request.method === "GET") return await consentPage(request, env, api);

    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    checkOrigin(request);

    if (request.headers.get("origin") !== url.origin)
      return new Response("Origin required", { status: 403 });

    const form = await consentForm(request);

    if (form instanceof Response) return form;

    return await completeConsent(request, env, api, form, user.email);
  } catch (e) {
    if (e instanceof AuthorizationError || e instanceof CimdFetchError)
      return new Response(
        "Authorization request expired, invalid, or could not be verified. Restart connection.",
        { status: 400 },
      );
    throw e;
  }
}

async function consentPage(
  request: Request,
  env: Env,
  api: ReturnType<ReturnType<typeof oauthServer>["getOAuthApi"]>,
) {
  const auth = await api.parseAuthRequest(request);
  const details = await api.describeConsent(auth);
  const consent = await api.beginConsent(auth);
  const shows: { slug: string }[] = [];
  let after = "";

  do {
    const page = await env.DIRECTORY.getByName("directory").list(after);
    shows.push(...page.items);
    after = page.next ?? "";
  } while (after);

  consent.headers.set("Content-Type", "text/html; charset=utf-8");

  return new Response(
    `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect to R2cast</title><main><h1>Allow ${escape(details.clientName)} to use R2cast?</h1><p>${details.clientDomain ? `Client domain: ${escape(details.clientDomain)}` : "This client name is self-reported."}</p><p>Authorization returns to <strong>${escape(details.redirectHost)}</strong>.</p>${details.redirectIsLoopback ? "<p>Only continue if you started signing in from this local app.</p>" : ""}<form method="post"><input type="hidden" name="handle" value="${escape(consent.handle)}"><fieldset><legend>Podcasts this connection can access</legend>${shows.map((s) => `<label><input type="checkbox" name="show" value="${escape(s.slug)}">${escape(s.slug)}</label><br>`).join("")}</fieldset><fieldset><legend>Capabilities (publishing disabled by default)</legend>${capabilities
      .filter((c) => c !== "grants:manage")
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
  if (Number(request.headers.get("content-length") ?? 0) > 16384)
    return new Response("Form too large", { status: 413 });

  if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))
    return new Response("Use an encoded consent form", { status: 400 });
  const reader = request.body?.getReader();
  let text = "";
  let bytes = 0;
  const decoder = new TextDecoder();

  if (reader)
    while (true) {
      const part = await reader.read();

      if (part.done) break;
      bytes += part.value.byteLength;

      if (bytes > 16384) {
        await reader.cancel();

        return new Response("Form too large", { status: 413 });
      }

      text += decoder.decode(part.value, { stream: true });
    }

  text += decoder.decode();

  return new URLSearchParams(text);
}

async function completeConsent(
  request: Request,
  env: Env,
  api: ReturnType<ReturnType<typeof oauthServer>["getOAuthApi"]>,
  form: URLSearchParams,
  email: string,
) {
  const handle = String(form.get("handle") ?? "");

  if (form.get("decision") !== "approve") {
    const denied = await api.denyConsent(request, handle);

    return new Response(null, { status: 302, headers: denied.headers });
  }

  const shows = form.getAll("show").map(String);

  const selected = form
    .getAll("capability")
    .map(String)
    .filter((c): c is Capability => Schema.is(Capability)(c) && c !== "grants:manage");

  if (!shows.length && !selected.includes("podcasts:create"))
    return new Response("Choose at least one podcast.", { status: 400 });

  for (const slug of shows)
    if (!(await env.DIRECTORY.getByName("directory").exists(slug)))
      return new Response("Unknown podcast.", { status: 400 });
  const approved = await api.approveConsent(request, handle);

  const credential = await env.DIRECTORY.getByName("directory").createGrant(
    { shows, capabilities: selected, expiresAt: null, idempotencyKey: tokenHash(handle) },
    email,
  );

  const completed = await api.completeAuthorization({
    request: approved.request,
    userId: email,
    metadata: { grantId: credential.grant.id },
    scope: approved.request.scope,
    props: { principal: credential.grant.principal },
  });

  approved.headers.set("Location", completed.redirectTo);

  return new Response(null, { status: 302, headers: approved.headers });
}
