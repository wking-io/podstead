import { operationData } from "./operation-response";
import { bindings } from "./bindings";
import { env } from "cloudflare:workers";
import { createExecutionContext, reset } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import type { JWTPayload } from "jose";
import worker from "../src/index";

let signing: Awaited<ReturnType<typeof generateKeyPair>>;

let rotated: Awaited<ReturnType<typeof generateKeyPair>>;

let config: Env;

const origin = "https://studio.example.com";

beforeAll(async () => {
  signing = await generateKeyPair("RS256");
  rotated = await generateKeyPair("RS256");
});

beforeEach(() => {
  config = {
    ...env,
    AUTH_MODE: "access",
    LOCAL_MEDIA: "false",
    ACCESS_AUD: "a".repeat(64),
    ACCESS_TEAM_DOMAIN: `test-${crypto.randomUUID()}.cloudflareaccess.com`,
  };
});

afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

async function token(claims: JWTPayload = {}, key = signing.privateKey, kid = "first") {
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({
    iss: `https://${config.ACCESS_TEAM_DOMAIN}`,
    aud: [config.ACCESS_AUD],
    sub: "owner-id",
    email: "owner@example.com",
    type: "app",
    iat: now,
    nbf: now,
    exp: now + 3600,
    ...claims,
  })
    .setProtectedHeader({ alg: "RS256", kid })
    .sign(key);
}

async function keys() {
  const first = { ...(await exportJWK(signing.publicKey)), kid: "first", alg: "RS256" };

  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ keys: [first] }));
}

function call<T>(
  path = "/api/shows",
  headers: HeadersInit = {},
  method = "GET",
  data?: T,
  settings = config,
) {
  const requestHeaders = new Headers(headers);

  if (!requestHeaders.has("Host")) {
    requestHeaders.set("Host", new URL(origin).host);
  }

  if (data) {
    requestHeaders.set("Content-Type", "application/json");
  }

  return worker.fetch(
    new Request(`${origin}${path}`, {
      method,
      headers: requestHeaders,
      body: data ? JSON.stringify(data) : undefined,
    }),
    settings,
    createExecutionContext(),
  );
}

it("serves machine-readable discovery at the control-plane root, without a dashboard", async () => {
  const response = await call("/");
  expect(response.headers.get("Content-Type")).toContain("application/json");
  expect(await response.json()).toEqual({
    name: "Podstead",
    version: "0.2.0",
    mcp: `${origin}/mcp`,
    ui: "on-demand task views",
  });
  expect(await (await call("/", {}, "HEAD")).text()).toBe("");
});

it("verifies the Access identity and permits owner administration without an admin secret", async () => {
  const fetch = await keys();
  const jwt = await token();
  const headers = { "Cf-Access-Jwt-Assertion": jwt, Origin: origin };
  const withoutAdmin = { ...config, ADMIN_TOKEN: "" };
  const session = await call("/api/session", headers, "GET", undefined, withoutAdmin);
  expect(await session.json()).toEqual({
    mode: "access",
    configured: true,
    user: { email: "owner@example.com" },
  });
  expect(session.headers.get("Set-Cookie")).toBeNull();
  expect(
    (
      await call(
        "/api/shows",
        headers,
        "POST",
        { slug: "access-show", title: "Access show" },
        withoutAdmin,
      )
    ).status,
  ).toBe(201);
  expect((await call("/api/shows", headers)).status).toBe(200);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toBe(`https://${config.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
});

it("does not trust spoofed email headers, old keys, old cookies, or agent credentials", async () => {
  const fetch = await keys();

  for (const headers of [
    new Headers({}),
    new Headers({ "Cf-Access-Authenticated-User-Email": "owner@example.com" }),
    new Headers({ Authorization: `Bearer ${bindings.ADMIN_TOKEN}` }),
    new Headers({ Authorization: `Bearer ${env.MCP_TOKEN}` }),
    new Headers({ Cookie: "r2cast_session=9999999999999.forged" }),
    new Headers({ "Cf-Access-Jwt-Assertion": "not-a-jwt" }),
  ]) {
    expect((await call("/api/shows", headers)).status).toBe(401);
  }

  expect(fetch).not.toHaveBeenCalled();
  expect((await call("/api/session", {}, "POST", { token: bindings.ADMIN_TOKEN })).status).toBe(
    405,
  );
  expect((await call("/api/session", {}, "DELETE")).status).toBe(405);
});

it("verifies owner tokens on protocol routes for CLI headers and browser cookies", async () => {
  await keys();
  const jwt = await token();
  const invalid = await token({ aud: ["b".repeat(64)] });

  for (const carry of [
    (value: string) => ({ "CF-Access-Token": value }),
    (value: string) => ({ Cookie: `unrelated=1; CF_Authorization=${value}` }),
  ]) {
    const response = await call(
      "/api/v1/capabilities",
      { ...carry(jwt), Origin: origin },
      "POST",
      {},
    );

    expect(response.status).toBe(200);
    expect((await operationData("capabilities", response)).value.actor.kind).toBe("owner");
    expect(
      (await call("/api/v1/capabilities", { ...carry(invalid), Origin: origin }, "POST", {}))
        .status,
    ).toBe(401);
  }

  const cookie = { Cookie: `CF_Authorization=${jwt}` };
  expect((await call("/api/v1/capabilities", cookie, "POST", {})).status).toBe(403);
  expect(
    (await call("/api/v1/capabilities", { ...cookie, Origin: "https://evil.example" }, "POST", {}))
      .status,
  ).toBe(403);
  expect(
    (
      await call(
        "/api/v1/capabilities",
        { ...cookie, Origin: origin, "CF-Access-Token": "invalid" },
        "POST",
        {},
      )
    ).status,
  ).toBe(401);
  expect(
    (
      await call(
        "/api/v1/capabilities",
        { Origin: origin, Cookie: `CF_Authorization=${jwt}; CF_Authorization=${invalid}` },
        "POST",
        {},
      )
    ).status,
  ).toBe(401);
  expect(
    (
      await call(
        "/api/v1/capabilities",
        { ...cookie, Origin: origin, Authorization: "Bearer invalid" },
        "POST",
        {},
      )
    ).status,
  ).toBe(401);
});

it("rejects wrong issuer, wrong audience, expired and not-yet-valid tokens, and service identities", async () => {
  await keys();
  const now = Math.floor(Date.now() / 1000);

  for (const claims of [
    { iss: "https://evil.cloudflareaccess.com" },
    { aud: ["b".repeat(64)] },
    { exp: now - 1 },
    { nbf: now + 300 },
    { exp: undefined },
    { iat: undefined },
    { sub: "" },
    { type: "org" },
    { email: undefined, common_name: "agent.access" },
  ]) {
    expect(
      (await call("/api/shows", { "Cf-Access-Jwt-Assertion": await token(claims) })).status,
    ).toBe(401);
  }

  expect(
    (await call("/api/shows", { "Cf-Access-Jwt-Assertion": await token({}, rotated.privateKey) }))
      .status,
  ).toBe(401);
});

it("refreshes public signing keys for a rotation after the cooldown", async () => {
  const fetch = await keys();
  expect((await call("/api/shows", { "Cf-Access-Jwt-Assertion": await token() })).status).toBe(200);
  const second = { ...(await exportJWK(rotated.publicKey)), kid: "second", alg: "RS256" };
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + 31_000);
  fetch.mockImplementation(async () => Response.json({ keys: [second] }));
  expect(
    (
      await call("/api/shows", {
        "Cf-Access-Jwt-Assertion": await token(
          { nbf: Math.floor(now / 1000) },
          rotated.privateKey,
          "second",
        ),
      })
    ).status,
  ).toBe(200);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("fails closed when Access is missing, misconfigured, unavailable, or on a remote local-mode host", async () => {
  for (const settings of [
    { ...config, ACCESS_AUD: "" },
    { ...config, ACCESS_TEAM_DOMAIN: "evil.example" },
    { ...config, AUTH_MODE: "unknown" },
    { ...env },
  ]) {
    expect(
      (
        await call(
          "/api/shows",
          { Authorization: `Bearer ${bindings.ADMIN_TOKEN}` },
          "GET",
          undefined,
          settings,
        )
      ).status,
    ).toBe(503);
  }

  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("secret upstream failure"));

  const response = await call("/api/shows", { "Cf-Access-Jwt-Assertion": await token() });
  expect(response.status).toBe(401);
  expect(await response.text()).not.toContain("secret upstream failure");
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("preserves browser Origin checks with a valid Access token", async () => {
  await keys();
  const headers = { "Cf-Access-Jwt-Assertion": await token(), Cookie: "CF_Authorization=browser" };
  expect(
    (
      await call("/api/shows", { ...headers, Origin: "https://evil.example" }, "POST", {
        slug: "blocked",
        title: "Blocked",
      })
    ).status,
  ).toBe(403);
  expect(
    (await call("/api/shows", headers, "POST", { slug: "blocked", title: "Blocked" })).status,
  ).toBe(403);
});

it("leaves MCP credentials draft-only when studio authentication uses Access", async () => {
  const response = await call(
    "/mcp",
    { Authorization: `Bearer ${env.MCP_TOKEN}`, Accept: "application/json, text/event-stream" },
    "POST",
    { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  );

  expect(response.status).toBe(200);
  const body = await response.text();
  expect(body).toContain("submit_episode_draft");
  expect(body).not.toContain('"name":"publish');
  expect((await call("/api/shows", { Authorization: `Bearer ${env.MCP_TOKEN}` })).status).toBe(401);
});
