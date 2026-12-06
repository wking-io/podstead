import { createHash } from "node:crypto";
import { assert } from "vitest";
import { operationData } from "./operation-response";
import { env } from "cloudflare:workers";
import { createExecutionContext, reset, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import type { JWTPayload } from "jose";
import worker from "../src/index";
import workerPackage from "../apps/worker/package.json" with { type: "json" };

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
  path = "/api/v1/list_podcasts",
  headers: HeadersInit = {},
  method = "POST",
  data?: T,
  settings = config,
) {
  const requestHeaders = new Headers(headers);

  if (!requestHeaders.has("Host")) {
    requestHeaders.set("Host", new URL(origin).host);
  }

  if (method === "POST") {
    requestHeaders.set("Content-Type", "application/json");
  }

  return worker.fetch(
    new Request(`${origin}${path}`, {
      method,
      headers: requestHeaders,
      body: method === "POST" ? JSON.stringify(data ?? {}) : undefined,
    }),
    settings,
    createExecutionContext(),
  );
}

it("serves machine-readable discovery at the control-plane root, without a dashboard", async () => {
  const response = await call("/", {}, "GET");
  expect(response.headers.get("Content-Type")).toContain("application/json");
  expect(await response.json()).toEqual({
    name: "Podstead",
    version: workerPackage.version,
    mcp: `${origin}/mcp`,
  });
  expect(await (await call("/", {}, "HEAD")).text()).toBe("");
});

it("verifies the configured owner and rejects unlisted signed-in users", async () => {
  const fetch = await keys();
  const headers = { "Cf-Access-Jwt-Assertion": await token(), Origin: origin };

  const response = await call("/api/v1/create_podcast", headers, "POST", {
    slug: "access-show",
    title: "Access show",
    idempotencyKey: crypto.randomUUID(),
  });

  expect(response.status).toBe(200);
  expect((await call(undefined, headers)).status).toBe(200);

  const unknown = {
    "Cf-Access-Jwt-Assertion": await token({ email: "unknown@example.com" }),
    Origin: origin,
  };

  expect((await call(undefined, unknown)).status).toBe(401);
  const refused = await call("/authorize", unknown, "GET");
  expect(refused.status).toBe(403);
  expect(await refused.text()).toContain(
    "You're signed in as unknown@example.com, which isn't this studio's owner or a collaborator.",
  );
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("rejects spoofed identity headers, arbitrary bearer tokens and forged cookies", async () => {
  const fetch = await keys();

  const invalidHeaders: Array<Record<string, string>> = [
    {},
    { "Cf-Access-Authenticated-User-Email": "owner@example.com" },
    { Authorization: "Bearer arbitrary-token" },
    { Cookie: "podstead_session=9999999999999.forged", Origin: origin },
    { "Cf-Access-Jwt-Assertion": "not-a-jwt" },
  ];

  for (const headers of invalidHeaders) {
    expect((await call(undefined, headers)).status).toBe(401);
  }

  expect(fetch).not.toHaveBeenCalled();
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
      (await call("/api/v1/list_podcasts", { "Cf-Access-Jwt-Assertion": await token(claims) }))
        .status,
    ).toBe(401);
  }

  expect(
    (
      await call("/api/v1/list_podcasts", {
        "Cf-Access-Jwt-Assertion": await token({}, rotated.privateKey),
      })
    ).status,
  ).toBe(401);
});

it("refreshes public signing keys for a rotation after the cooldown", async () => {
  const fetch = await keys();
  expect(
    (await call("/api/v1/list_podcasts", { "Cf-Access-Jwt-Assertion": await token() })).status,
  ).toBe(200);
  const second = { ...(await exportJWK(rotated.publicKey)), kid: "second", alg: "RS256" };
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + 31_000);
  fetch.mockImplementation(async () => Response.json({ keys: [second] }));
  expect(
    (
      await call("/api/v1/list_podcasts", {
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
          "/api/v1/list_podcasts",
          { Authorization: "Bearer invalid-token" },
          "POST",
          {},
          settings,
        )
      ).status,
    ).toBe(401);
  }

  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("secret upstream failure"));

  const response = await call("/api/v1/list_podcasts", {
    "Cf-Access-Jwt-Assertion": await token(),
  });

  expect(response.status).toBe(401);
  expect(await response.text()).not.toContain("secret upstream failure");
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("preserves browser Origin checks with a valid Access token", async () => {
  await keys();
  const headers = { "Cf-Access-Jwt-Assertion": await token(), Cookie: "CF_Authorization=browser" };
  expect(
    (
      await call("/api/v1/list_podcasts", { ...headers, Origin: "https://evil.example" }, "POST", {
        slug: "blocked",
        title: "Blocked",
      })
    ).status,
  ).toBe(403);
  expect(
    (await call("/api/v1/list_podcasts", headers, "POST", { slug: "blocked", title: "Blocked" }))
      .status,
  ).toBe(403);
});

async function collaboration() {
  await keys();
  const owner = { "Cf-Access-Jwt-Assertion": await token(), Origin: origin };

  for (const slug of ["shared-show", "private-show"]) {
    expect(
      (
        await call("/api/v1/create_podcast", owner, "POST", {
          slug,
          title: slug,
          idempotencyKey: crypto.randomUUID(),
        })
      ).status,
    ).toBe(200);
  }

  const memberInput = {
    email: "Editor@Example.com",
    shows: ["shared-show"],
    capabilities: [
      "podcasts:read",
      "drafts:write",
      "assets:upload",
      "assets:preview",
      "releases:prepare",
    ],
    idempotencyKey: crypto.randomUUID(),
  };

  const added = await call("/api/v1/add_collaborator", owner, "POST", memberInput);
  expect(added.status).toBe(200);
  const member = (await operationData("add_collaborator", added)).value;
  expect(member.email).toBe("editor@example.com");
  const repeated = await call("/api/v1/add_collaborator", owner, "POST", memberInput);
  expect((await operationData("add_collaborator", repeated)).value.id).toBe(member.id);

  return {
    owner,
    member,
    headers: { "Cf-Access-Jwt-Assertion": await token({ email: member.email }), Origin: origin },
  };
}

it("scopes individual sign-ins to assigned podcasts and prevents privilege escalation", async () => {
  const { owner, member, headers } = await collaboration();
  const listed = await call("/api/v1/list_podcasts", headers);
  expect(
    (await operationData("list_podcasts", listed)).value.items.map((item) => item.slug),
  ).toEqual(["shared-show"]);
  expect(
    (await call("/api/v1/get_podcast", headers, "POST", { slug: "private-show" })).status,
  ).toBe(403);
  expect(
    (
      await call("/api/v1/save_episode", headers, "POST", {
        slug: "shared-show",
        id: crypto.randomUUID(),
        revision: 0,
        episode: { title: "Collaborative draft" },
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("/api/v1/publish_release", headers, "POST", {
        slug: "shared-show",
        releaseId: crypto.randomUUID(),
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBe(403);
  expect((await call("/api/v1/list_collaborators", headers)).status).toBe(403);
  expect(
    (
      await call("/api/v1/create_podcast", headers, "POST", {
        slug: "new-show",
        title: "Denied",
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBe(403);
  const directory = env.DIRECTORY.getByName("directory");
  await runInDurableObject(directory, (instance) => {
    expect(() =>
      instance.connectionGrant(
        {
          shows: ["private-show"],
          capabilities: ["podcasts:read"],
          expiresAt: null,
          idempotencyKey: crypto.randomUUID(),
        },
        member.email,
      ),
    ).toThrow();
    expect(() =>
      instance.connectionGrant(
        {
          shows: ["shared-show"],
          capabilities: ["releases:publish"],
          expiresAt: null,
          idempotencyKey: crypto.randomUUID(),
        },
        member.email,
      ),
    ).toThrow();
  });
  expect(
    (
      await call("/api/v1/add_collaborator", owner, "POST", {
        email: "another@example.com",
        shows: ["shared-show"],
        capabilities: ["podcasts:read", "grants:manage"],
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBe(403);
});

it("revocation invalidates a collaborator's sign-in, delegated agent, uploads and previews", async () => {
  const { owner, member, headers } = await collaboration();
  const directory = env.DIRECTORY.getByName("directory");

  const connection = await directory.connectionGrant(
    {
      shows: ["shared-show"],
      capabilities: ["podcasts:read", "assets:preview", "assets:upload"],
      expiresAt: null,
      idempotencyKey: crypto.randomUUID(),
    },
    member.email,
  );

  expect(await directory.principal(connection.grant.principal)).not.toBeNull();
  const key = `uploads/shared-show/${crypto.randomUUID()}.mp3`;
  await env.PRIVATE.put(key, "ID3audio", { httpMetadata: { contentType: "audio/mpeg" } });

  const preview = (
    await operationData(
      "preview_asset",
      await call("/api/v1/preview_asset", headers, "POST", { slug: "shared-show", key }),
    )
  ).value;

  const upload = (
    await operationData(
      "prepare_upload",
      await call("/api/v1/prepare_upload", headers, "POST", {
        slug: "shared-show",
        type: "audio/mpeg",
        bytes: 8,
        idempotencyKey: crypto.randomUUID(),
      }),
    )
  ).value;

  expect(
    (await call(new URL(preview.url).pathname + new URL(preview.url).search, {}, "GET")).status,
  ).toBe(200);
  expect(
    (
      await call("/api/v1/revoke_collaborator", owner, "POST", {
        id: member.id,
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBe(200);
  expect((await call("/api/v1/list_podcasts", headers)).status).toBe(401);
  expect(await directory.principal(connection.grant.principal)).toBeNull();
  expect(
    (await call(new URL(preview.url).pathname + new URL(preview.url).search, {}, "GET")).status,
  ).toBe(403);

  const transfer = await worker.fetch(
    new Request(`${upload.partUrl}&part=1`, {
      method: "PUT",
      headers: { "Content-Length": "8" },
      body: "ID3audio",
    }),
    config,
    createExecutionContext(),
  );

  expect(transfer.status).toBe(403);
  expect((await call("/api/v1/list_podcasts", owner)).status).toBe(200);
});

async function consentRequest(headers: HeadersInit) {
  const callback = "http://127.0.0.1:5643/callback";

  const registration = await call("/oauth/register", {}, "POST", {
    client_name: "Collaborator client",
    redirect_uris: [callback],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  });

  const client = await registration.json<{ client_id: string }>();
  const verifier = "a".repeat(64);

  const query = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: callback,
    response_type: "code",
    scope: "podstead offline_access",
    resource: `${origin}/mcp`,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "collaboration",
  });

  const consent = await call(`/authorize?${query.toString()}`, headers, "GET");
  expect(consent.status).toBe(200);
  const html = await consent.text();
  expect(html).toContain('value="shared-show"');
  expect(html).not.toContain('value="private-show"');
  expect(html).not.toContain('value="releases:publish"');
  const handle = /name="handle" value="([^"]+)"/.exec(html)?.[1];
  assert.ok(handle);

  const cookie = consent.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

  return { callback, client, verifier, handle, cookie };
}

async function approveConnection(
  headers: HeadersInit,
  consent: Awaited<ReturnType<typeof consentRequest>>,
  capability: string,
) {
  const form = new URLSearchParams({
    handle: consent.handle,
    decision: "approve",
    show: "shared-show",
    capability,
  });

  const requestHeaders = new Headers(headers);
  requestHeaders.set("Cookie", consent.cookie);
  requestHeaders.set("Content-Type", "application/x-www-form-urlencoded");

  return worker.fetch(
    new Request(`${origin}/authorize`, {
      method: "POST",
      headers: requestHeaders,
      body: form.toString(),
    }),
    config,
    createExecutionContext(),
  );
}

it("OAuth consent cannot exceed a collaborator's access and issued tokens follow membership revocation", async () => {
  const { owner, member, headers } = await collaboration();
  const forged = await consentRequest(headers);
  expect((await approveConnection(headers, forged, "releases:publish")).status).toBe(403);
  const consent = await consentRequest(headers);
  const approved = await approveConnection(headers, consent, "podcasts:read");
  expect(approved.status).toBe(302);
  const location = approved.headers.get("Location");
  assert.ok(location);
  const code = new URL(location).searchParams.get("code");
  assert.ok(code);

  const response = await worker.fetch(
    new Request(`${origin}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: consent.client.client_id,
        code,
        redirect_uri: consent.callback,
        code_verifier: consent.verifier,
        resource: `${origin}/mcp`,
      }).toString(),
    }),
    config,
    createExecutionContext(),
  );

  expect(response.status).toBe(200);
  const credential = await response.json<{ access_token: string }>();
  const bearer = { Authorization: `Bearer ${credential.access_token}` };
  const listed = await call("/api/v1/list_podcasts", bearer);
  expect(
    (await operationData("list_podcasts", listed)).value.items.map((value) => value.slug),
  ).toEqual(["shared-show"]);
  await call("/api/v1/revoke_collaborator", owner, "POST", {
    id: member.id,
    idempotencyKey: crypto.randomUUID(),
  });
  expect((await call("/api/v1/list_podcasts", bearer)).status).toBe(401);
  const grantsAfter = await operationData("list_grants", await call("/api/v1/list_grants", owner));
  const delegated = grantsAfter.value.filter((grant) => grant.collaboratorId === member.id);
  expect(delegated.length).toBeGreaterThan(0);
  expect(delegated.every((grant) => grant.revokedAt !== null)).toBe(true);
});

it("replacing an expired membership does not revive its previous connections", async () => {
  const { owner, member } = await collaboration();
  const directory = env.DIRECTORY.getByName("directory");

  const connection = await directory.connectionGrant(
    {
      shows: member.shows,
      capabilities: ["podcasts:read"],
      expiresAt: null,
      idempotencyKey: "original-connection",
    },
    member.email,
  );

  await runInDurableObject(directory, (_, state) => {
    state.storage.sql.exec(
      "UPDATE collaborators SET document=json_set(document,'$.expiresAt',?) WHERE id=?",
      new Date(Date.now() - 1000).toISOString(),
      member.id,
    );
  });
  expect(await directory.session(member.email)).toBeNull();
  expect(await directory.principal(connection.grant.principal)).toBeNull();
  await call("/api/v1/revoke_collaborator", owner, "POST", {
    id: member.id,
    idempotencyKey: crypto.randomUUID(),
  });

  const response = await call("/api/v1/add_collaborator", owner, "POST", {
    email: member.email,
    shows: member.shows,
    capabilities: member.capabilities,
    idempotencyKey: crypto.randomUUID(),
  });

  const replacement = (await operationData("add_collaborator", response)).value;
  expect(replacement.id).not.toBe(member.id);
  expect((await directory.session(member.email))?.id).toBe(replacement.id);
  expect(await directory.principal(connection.grant.principal)).toBeNull();
});

const agentGrant = {
  id: "agent-grant",
  principal: "agent-grant",
  shows: [],
  capabilities: [],
  expiresAt: null,
  revokedAt: null,
};

it("starts a new show's contact email at the email of the person creating it", async () => {
  const { owner, member } = await collaboration();
  const shared = await call("/api/v1/get_podcast", owner, "POST", { slug: "shared-show" });
  expect((await operationData("get_podcast", shared)).value.show.email).toBe("owner@example.com");

  const directory = env.DIRECTORY.getByName("directory");

  expect(
    await directory.creatorEmail({
      id: member.id,
      kind: "collaborator",
      source: "api",
      grants: [],
    }),
  ).toBe("editor@example.com");
  expect(
    await directory.creatorEmail({
      id: "agent-grant",
      kind: "agent",
      source: "mcp",
      grants: [{ ...agentGrant, collaboratorId: member.id }],
    }),
  ).toBe("editor@example.com");
  expect(
    await directory.creatorEmail({
      id: "agent-grant",
      kind: "agent",
      source: "mcp",
      grants: [agentGrant],
    }),
  ).toBe("owner@example.com");
});
