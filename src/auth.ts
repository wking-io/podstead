import { Option, Schema } from "effect";
import { createHash, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, jwksCache } from "jose";
import type { JWKSCacheInput } from "jose";
import { fail } from "@r2cast/contracts";

// Cache public signing keys only. Each request owns its resolver and fetch promises.
let publicKeys: { issuer: string; cache: JWKSCacheInput } | undefined;

export function localAuth(request: Request, env: Env) {
  return (
    env.AUTH_MODE === "local" &&
    env.LOCAL_MEDIA === "true" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(request.url).hostname) &&
    !env.ACCESS_TEAM_DOMAIN &&
    !env.ACCESS_AUD
  );
}

export function accessConfigured(env: Env) {
  return (
    env.AUTH_MODE === "access" &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.cloudflareaccess\.com$/.test(env.ACCESS_TEAM_DOMAIN) &&
    /^[a-f0-9]{64}$/.test(env.ACCESS_AUD)
  );
}

function localIdentity(request: Request): { email: string } | null {
  if (request.headers.has("authorization")) {
    return null;
  }

  const origin = request.headers.get("origin");

  if (
    (origin && origin !== new URL(request.url).origin) ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return null;
  }

  return { email: "Local development" };
}

const OwnerClaims = Schema.Struct({
  type: Schema.Literal("app"),
  sub: Schema.String.check(Schema.isMinLength(1)),
  email: Schema.String.check(Schema.isPattern(/@/)),
});

function ownerToken(request: Request) {
  // Protocol routes bypass Access at the edge so agents can authenticate there.
  // Owners still send their signed application token, either explicitly from
  // the CLI or in the browser session cookie. Every carrier uses the same JWT
  // verification below; an invalid explicit header never falls back to a cookie.
  const cookies = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((value) => value.trim())
    .filter((value) => value.startsWith("CF_Authorization="));

  return (
    request.headers.get("cf-access-jwt-assertion") ??
    request.headers.get("cf-access-token") ??
    (cookies.length === 1 ? cookies[0].slice("CF_Authorization=".length) : null)
  );
}

export async function identity(request: Request, env: Env): Promise<{ email: string } | null> {
  if (localAuth(request, env)) {
    return localIdentity(request);
  }

  if (!accessConfigured(env)) {
    return null;
  }

  const token = ownerToken(request);

  if (!token || token.length > 16_384) {
    return null;
  }

  const issuer = `https://${env.ACCESS_TEAM_DOMAIN}`;
  const cache: JWKSCacheInput = publicKeys?.issuer === issuer ? { ...publicKeys.cache } : {};

  const keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`), {
    [jwksCache]: cache,
    timeoutDuration: 5000,
  });

  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: env.ACCESS_AUD,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat", "sub", "email"],
    });

    // Only human identities from the studio application can administer podcasts.
    // Service tokens (including the agent's separate Access app) are not owners.
    return Schema.decodeUnknownOption(OwnerClaims)(payload).pipe(
      Option.map((claims) => ({ email: claims.email })),
      Option.getOrNull,
    );
  } catch {
    return null;
  } finally {
    if ("jwks" in cache) {
      publicKeys = { issuer, cache };
    }
  }
}

const digest = (s: string) => createHash("sha256").update(s).digest();

const equal = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

export function agentAuthorized(
  request: Request,
  env: { MCP_TOKEN?: string; ADMIN_TOKEN?: string },
): boolean {
  const token = env.MCP_TOKEN;

  if (!token || token.length < 32 || equal(token, env.ADMIN_TOKEN ?? "")) {
    return false;
  }

  const bearer = request.headers.get("authorization");

  return !!bearer?.startsWith("Bearer ") && equal(bearer.slice(7), token);
}

export function checkOrigin(request: Request) {
  if (["GET", "HEAD"].includes(request.method)) {
    return;
  }

  const origin = request.headers.get("origin");

  if (origin && origin !== new URL(request.url).origin) {
    throw fail("Forbidden", "Cross-origin requests are not allowed.");
  }

  // Non-browser tools authenticate with a bearer key. Cookie writes must carry Origin.
  if (!origin && request.headers.has("cookie") && !request.headers.has("authorization")) {
    throw fail("Forbidden", "Missing request origin.");
  }
}
