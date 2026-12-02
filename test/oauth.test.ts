import { assert } from "vitest";
import { Schema } from "effect";
import { operationData } from "./operation-response";
import { env, exports } from "cloudflare:workers";
import { reset } from "cloudflare:test";
import { afterEach, expect, it } from "vitest";
import { createHash } from "node:crypto";

afterEach(reset);

it("completes OAuth PKCE consent with publishing unchecked, and revocation invalidates the token", async () => {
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
  expect(html).toContain('value="releases:publish" >');
  expect(html).not.toContain('value="releases:publish" checked');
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

  const credential = Schema.decodeUnknownSync(Schema.Struct({ access_token: Schema.String }))(
    await token.json(),
  );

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
  const grants = await env.DIRECTORY.getByName("directory").listGrants();
  await env.DIRECTORY.getByName("directory").revokeGrant(
    { id: grants[0].id, idempotencyKey: crypto.randomUUID() },
    "owner",
  );
  expect((await caps()).status).toBe(401);
});

it("returns a recoverable error for an invalid consent request", async () => {
  const response = await exports.default.fetch("https://localhost:8787/authorize");
  expect(response.status).toBe(400);
  expect(await response.text()).toContain("Restart connection");
});
