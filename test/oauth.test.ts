import { assert } from "vitest";
import { Schema } from "effect";
import { operationData } from "./operation-response";
import { env, exports } from "cloudflare:workers";
import { reset, runInDurableObject } from "cloudflare:test";
import { afterEach, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { renderConsentPage } from "../src/consent-page";
import { agentPublishingMode } from "../src/publishing";

afterEach(reset);

it("completes OAuth PKCE consent with full access offered by default, and revocation invalidates the token", async () => {
  const origin = "https://localhost:8787";
  const resource = `${origin}/mcp`;
  const callback = "http://127.0.0.1:5643/callback";
  await exports.default.fetch(`${origin}/api/v1/create_podcast`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      slug: "oauth-show",
      title: "OAuth show",
      idempotencyKey: crypto.randomUUID(),
    }),
  });

  const request = (path: string, init?: RequestInit) =>
    exports.default.fetch(`${origin}${path}`, init);

  const metadata = await request("/.well-known/oauth-protected-resource/mcp");
  expect(
    Schema.decodeUnknownSync(Schema.Struct({ resource: Schema.String }))(await metadata.json())
      .resource,
  ).toBe(resource);

  const registration = await request("/oauth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Test client",
      redirect_uris: [callback],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });

  expect(registration.status).toBe(201);

  const client = Schema.decodeUnknownSync(Schema.Struct({ client_id: Schema.String }))(
    await registration.json(),
  );

  const verifier = "a".repeat(64);
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  const query = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: callback,
    response_type: "code",
    scope: "podstead offline_access",
    resource,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "state-123",
  });

  const consent = await request(`/authorize?${query.toString()}`);
  expect(consent.status).toBe(200);
  const html = await consent.text();
  expect(html).toContain('value="releases:publish" checked');
  expect(html).toContain('name="allShows" value="1" checked');
  const handle = /name="handle" value="([^"]+)"/.exec(html)?.[1];
  assert.ok(handle);

  const cookies = consent.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

  const form = new URLSearchParams({ handle, decision: "approve", show: "oauth-show" });
  form.append("capability", "podcasts:read");
  form.append("capability", "drafts:write");

  const approved = await request("/authorize", {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: cookies,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
    redirect: "manual",
  });

  expect(approved.status, await approved.clone().text()).toBe(302);
  const location = approved.headers.get("Location");
  assert.ok(location);
  const redirect = new URL(location);
  const code = redirect.searchParams.get("code");
  assert.ok(code);
  expect(redirect.searchParams.get("state")).toBe("state-123");

  const tokenBody = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: client.client_id,
    code,
    redirect_uri: callback,
    code_verifier: verifier,
    resource,
  });

  const token = await request("/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: tokenBody.toString(),
  });

  expect(token.status, await token.clone().text()).toBe(200);

  const credential = Schema.decodeUnknownSync(
    Schema.Struct({ access_token: Schema.String, refresh_token: Schema.String }),
  )(await token.json());

  const caps = () =>
    request("/api/v1/capabilities", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credential.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ slug: "oauth-show" }),
    });

  const permissions = await caps();
  expect(permissions.status).toBe(200);
  expect(
    (await operationData("capabilities", permissions)).value.operations.find(
      (o) => o.name === "publish_release",
    )?.available,
  ).toBe(false);
  const directory = env.DIRECTORY.getByName("directory");
  const grants = await directory.listGrants();

  const storedHash = await runInDurableObject(
    directory,
    (_, state) =>
      state.storage.sql
        .exec<{ token_hash: string | null }>(
          "SELECT token_hash FROM agent_grants WHERE id=?",
          grants[0].id,
        )
        .one().token_hash,
  );

  expect(storedHash).toBeNull();
  await directory.revokeGrant({ id: grants[0].id, idempotencyKey: crypto.randomUUID() }, "owner");
  expect((await caps()).status).toBe(401);

  const refreshed = await request("/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: client.client_id,
      refresh_token: credential.refresh_token,
      resource,
    }).toString(),
  });

  expect(refreshed.status).toBe(400);
});

it("returns a recoverable error for an invalid consent request", async () => {
  const response = await exports.default.fetch("https://localhost:8787/authorize");
  expect(response.status).toBe(400);
  expect(await response.text()).toContain("Start connecting again from your app.");
});

it("rejects OAuth consent approval with zero capabilities", async () => {
  const origin = "https://localhost:8787";
  const resource = `${origin}/mcp`;
  const callback = "http://127.0.0.1:5644/callback";

  await exports.default.fetch(`${origin}/api/v1/create_podcast`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      slug: "empty-cap-show",
      title: "Empty cap show",
      idempotencyKey: crypto.randomUUID(),
    }),
  });

  const registration = await exports.default.fetch(`${origin}/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Zero cap client",
      redirect_uris: [callback],
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });

  const client = Schema.decodeUnknownSync(Schema.Struct({ client_id: Schema.String }))(
    await registration.json(),
  );

  const challenge = createHash("sha256").update("b".repeat(64)).digest("base64url");

  const query = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: callback,
    response_type: "code",
    scope: "podstead",
    resource,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "state-empty",
  });

  const consent = await exports.default.fetch(`${origin}/authorize?${query.toString()}`);

  const html = await consent.text();
  const handle = /name="handle" value="([^"]+)"/.exec(html)?.[1];
  assert.ok(handle);

  const cookies = consent.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

  const approved = await exports.default.fetch(`${origin}/authorize?${query.toString()}`, {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: cookies,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      handle,
      decision: "approve",
      show: "empty-cap-show",
    }).toString(),
  });

  expect(approved.status).toBe(400);
  expect(approved.headers.get("content-type")).toContain("text/html");
  const errorHtml = await approved.text();
  expect(errorHtml).toContain('role="alert"');
  expect(errorHtml).toContain("Choose at least one permission.");
  expect(errorHtml).toContain('value="empty-cap-show" checked');
  expect(await env.DIRECTORY.getByName("directory").listGrants()).toHaveLength(0);
});

const consentPageFor = (agentPublishing: string | undefined) =>
  renderConsentPage({
    clientName: "Test client",
    redirectHost: "127.0.0.1",
    redirectIsLoopback: true,
    handle: "handle",
    shows: [],
    capabilities: ["podcasts:read", "podcasts:create", "releases:publish", "releases:withdraw"],
    agentPublishing: agentPublishingMode(agentPublishing),
    offerAllShows: true,
  });

it("starts everything checked on the consent page unless the installation is in review mode", () => {
  const html = consentPageFor("review");
  expect(html).toContain('value="releases:publish">');
  expect(html).not.toContain('value="releases:publish" checked');
  expect(html).toContain("review mode");

  for (const mode of [undefined, "agent", "unexpected"]) {
    const full = consentPageFor(mode);
    expect(full).toContain('value="releases:publish" checked');
    expect(full).toContain('value="releases:withdraw" checked');
    expect(full).toContain('name="allShows" value="1" checked');
    expect(full).toContain("full access");
  }
});

const registerLoopbackClient = async (origin: string) => {
  const registration = await exports.default.fetch(`${origin}/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Podstead CLI",
      redirect_uris: ["http://127.0.0.1/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });

  return Schema.decodeUnknownSync(Schema.Struct({ client_id: Schema.String }))(
    await registration.json(),
  ).client_id;
};

it("signs the CLI in as the owner through OAuth and refreshes the session", async () => {
  const origin = "https://localhost:8787";
  const resource = `${origin}/mcp`;
  const callback = "http://127.0.0.1:49152/callback";
  const clientId = await registerLoopbackClient(origin);
  const verifier = "b".repeat(64);
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callback,
    response_type: "code",
    scope: "podstead podstead:session offline_access",
    resource,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "cli-state",
  });

  const consent = await exports.default.fetch(`${origin}/authorize?${query.toString()}`);
  expect(consent.status).toBe(200);
  const html = await consent.text();
  expect(html).toContain("Sign in Podstead CLI as");
  expect(html).toContain("podstead logout");
  expect(html).not.toContain('name="capability"');
  const handle = /name="handle" value="([^"]+)"/.exec(html)?.[1];
  assert.ok(handle);

  const approved = await exports.default.fetch(`${origin}/authorize`, {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: consent.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; "),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ handle, session: "1", decision: "approve" }).toString(),
    redirect: "manual",
  });

  expect(approved.status, await approved.clone().text()).toBe(302);
  const code = new URL(approved.headers.get("Location") ?? "").searchParams.get("code");
  assert.ok(code);

  const exchange = (body: Record<string, string>) =>
    exports.default.fetch(`${origin}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, resource, ...body }).toString(),
    });

  const tokens = Schema.decodeUnknownSync(
    Schema.Struct({ access_token: Schema.String, refresh_token: Schema.String }),
  );

  const issued = await exchange({
    grant_type: "authorization_code",
    code,
    redirect_uri: callback,
    code_verifier: verifier,
  });

  expect(issued.status, await issued.clone().text()).toBe(200);
  const first = tokens(await issued.json());

  const capabilities = async (access: string) =>
    exports.default.fetch(`${origin}/api/v1/capabilities`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${access}`,
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: "{}",
    });

  const owner = await capabilities(first.access_token);
  expect(owner.status, await owner.clone().text()).toBe(200);
  const described = (await operationData("capabilities", owner)).value;
  expect(described.actor.kind).toBe("owner");
  expect(described.operations.find((o) => o.name === "create_grant")?.available).toBe(true);
  expect(await env.DIRECTORY.getByName("directory").listGrants()).toEqual([]);

  const refreshed = await exchange({
    grant_type: "refresh_token",
    refresh_token: first.refresh_token,
  });

  expect(refreshed.status).toBe(200);

  const second = tokens(await refreshed.json());
  expect((await capabilities(second.access_token)).status).toBe(200);

  const revoked = await exchange({ token: second.refresh_token, token_type_hint: "refresh_token" });
  expect(revoked.status).toBe(200);

  expect((await capabilities(second.access_token)).status).toBe(401);
});

it("refuses a CLI session that would leave this computer", async () => {
  const origin = "https://localhost:8787";

  const registration = await exports.default.fetch(`${origin}/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Podstead CLI",
      redirect_uris: ["https://elsewhere.example/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });

  const clientId = Schema.decodeUnknownSync(Schema.Struct({ client_id: Schema.String }))(
    await registration.json(),
  ).client_id;

  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: "https://elsewhere.example/callback",
    response_type: "code",
    scope: "podstead podstead:session offline_access",
    resource: `${origin}/mcp`,
    code_challenge: createHash("sha256").update("c".repeat(64)).digest("base64url"),
    code_challenge_method: "S256",
    state: "x",
  });

  const response = await exports.default.fetch(`${origin}/authorize?${query.toString()}`);
  expect(response.status).toBe(400);
  expect(await response.text()).toContain("must return to this computer");
});
