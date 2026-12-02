import { assert } from "vitest";
import { publishedText } from "./published";
import { Schema } from "effect";
import { Asset, outputs } from "../packages/contracts/src/index";
import type { Operation, EncodedInput } from "../packages/contracts/src/index";
import { commandData, operationData } from "./operation-response";
import { mcpData, legacyDraft, legacyEpisode, legacyUpload } from "./mcp-response";
import coverBase64 from "./fixtures/cover.base64?raw";
import { env, exports } from "cloudflare:workers";
import { reset, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, expect, it } from "vitest";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { publicKey } from "../src/model";
import { agentAuthorized } from "../src/auth";

const send = <T>(message: T) =>
  exports.default.fetch(`${origin}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${agent}`,
      Host: "localhost:8787",
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify(message),
  });

const key = () => crypto.randomUUID();

const admin = "test-admin-key-not-for-production-1234567890";

const agent = "test-agent-key-not-for-production-0987654321";

const origin = "http://localhost:8787";

const clients: Array<Client> = [];

const request = <T>(path: string, method = "GET", data?: T, token = "") => {
  const headers = new Headers({ Origin: origin, "Content-Type": "application/json" });

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  return exports.default.fetch(`${origin}${path}`, {
    method,
    headers,
    body: data ? JSON.stringify(data) : undefined,
  });
};

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  await reset();
});

async function connect(token = agent) {
  const client = new Client({ name: "integration-test", version: "1.0.0" });
  clients.push(client);
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}`, Host: "localhost:8787" } },
      fetch: (input, init) => exports.default.fetch(new Request(input, init)),
    }),
  );

  return client;
}

async function fixture(slug = "agent-show") {
  const key = `uploads/${slug}/${crypto.randomUUID()}.png`;
  expect((await request("/api/shows", "POST", { slug, title: "Agent show" })).status).toBe(201);
  const podcast = env.PODCASTS.getByName(slug);
  const snapshot = await podcast.snapshot();

  await env.PRIVATE.put(key, "cover", { httpMetadata: { contentType: "image/png" } });
  await podcast.saveShow(
    {
      ...snapshot.show,
      description: "About this podcast",
      author: "Owner",
      email: "owner@example.com",
      cover: { key, bytes: 5, type: "image/png" },
    },
    snapshot.show.revision,
  );

  return podcast;
}

async function upload(client: Client, slug = "agent-show") {
  const session = Schema.decodeUnknownSync(legacyUpload)(
    mcpData(
      await client.callTool({
        name: "prepare_episode_upload",
        arguments: { slug, type: "audio/mpeg", bytes: 8 },
      }),
    ),
  );

  const part = await exports.default.fetch(`${session.partUrl}&part=1`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${agent}`, "Content-Length": "8" },
    body: "ID3audio",
  });

  expect(part.status).toBe(200);

  const response = await exports.default.fetch(session.completeUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${agent}`, "Content-Type": "application/json" },
    body: JSON.stringify([await part.json()]),
  });

  expect(response.status).toBe(200);

  return session;
}

it("serves MCP discovery with only read and draft tools and isolates agent credentials", async () => {
  const client = await connect();
  const tools = (await client.listTools()).tools;
  expect(tools.map((t) => t.name)).toEqual(
    expect.arrayContaining([
      "get_distribution",
      "get_episode",
      "get_podcast",
      "list_podcasts",
      "prepare_episode_upload",
      "submit_episode_draft",
      "prepare_release",
      "open_view",
    ]),
  );
  expect(tools.map((t) => t.name)).not.toEqual(expect.arrayContaining(["publish_release"]));
  expect(tools.find((t) => t.name === "get_podcast")?._meta).toBeUndefined();
  expect(tools.find((t) => t.name === "open_view")?._meta).toHaveProperty("ui");
  expect(
    Schema.decodeUnknownSync(outputs.list_podcasts)(
      mcpData(await client.callTool({ name: "list_podcasts", arguments: {} })),
    ).items,
  ).toEqual([]);

  for (const token of ["wrong", admin]) {
    expect((await request("/mcp", "POST", {}, token)).status).toBe(401);
  }

  expect((await request("/api/shows", "GET", undefined, agent)).status).toBe(401);
  expect((await request("/api/session", "POST", { token: agent }, agent)).status).toBe(405);

  const otherOrigin = await exports.default.fetch(`${origin}/mcp`, {
    method: "POST",
    headers: { Authorization: `Bearer ${agent}`, Origin: "https://evil.example" },
  });

  expect(otherOrigin.status).toBe(403);
  expect(
    agentAuthorized(new Request(origin, { headers: { Authorization: `Bearer ${admin}` } }), {
      ...env,
      MCP_TOKEN: admin,
    }),
  ).toBe(false);
});

it("uploads privately, requires owner approval, supports preview ranges, and keeps retries idempotent after publication", async () => {
  const podcast = await fixture();
  const client = await connect();
  const session = await upload(client);

  const args = {
    slug: "agent-show",
    key: session.key,
    uploadId: session.uploadId,
    metadata: { title: "Agent submitted episode", description: "Review these notes", duration: 42 },
  };

  const submitted = await client.callTool({ name: "submit_episode_draft", arguments: args });
  expect(submitted.isError).not.toBe(true);
  const { episode, reviewUrl } = Schema.decodeUnknownSync(legacyDraft)(mcpData(submitted));
  expect(episode).toMatchObject({
    status: "draft",
    source: "agent",
    approvedAt: null,
    publishAt: null,
  });
  expect(reviewUrl).toContain(`?show=agent-show&episode=${episode.id}`);
  await runDurableObjectAlarm(podcast);
  expect(await env.PUBLIC.head(publicKey(session.key))).toBeNull();
  expect(await env.PUBLIC.get("shows/agent-show/feed.xml")).toBeNull();
  const previewPath = `/api/shows/agent-show/episodes/${episode.id}/audio`;

  const preview = await exports.default.fetch(`${origin}${previewPath}`, {
    headers: { Range: "bytes=0-2" },
  });

  expect(preview.status).toBe(206);
  expect(await preview.text()).toBe("ID3");
  expect(preview.headers.get("Cache-Control")).toBe("private, no-store");
  expect((await request(previewPath, "GET", undefined, agent)).status).toBe(401);
  expect((await exports.default.fetch(`${origin}${previewPath}`)).status).toBe(200);

  const denied = await request(
    `/api/shows/agent-show/episodes/${episode.id}`,
    "PUT",
    {
      episode: { ...episode, status: "published", publishAt: new Date().toISOString() },
      revision: episode.revision,
    },
    agent,
  );

  expect(denied.status).toBe(401);

  const approved = await request(`/api/shows/agent-show/episodes/${episode.id}`, "PUT", {
    episode: {
      ...episode,
      title: "Owner approved title",
      status: "published",
      publishAt: new Date().toISOString(),
    },
    revision: episode.revision,
  });

  expect(approved.status).toBe(200);
  expect(Schema.decodeUnknownSync(legacyEpisode)(await approved.json()).approvedAt).toBeTruthy();
  await runDurableObjectAlarm(podcast);
  expect(await env.PUBLIC.head(publicKey(session.key))).not.toBeNull();
  expect(await publishedText("shows/agent-show/feed.xml")).toContain("Owner approved title");

  const retried = Schema.decodeUnknownSync(legacyDraft)(
    mcpData(await client.callTool({ name: "submit_episode_draft", arguments: args })),
  );

  expect(retried.episode).toMatchObject({
    id: episode.id,
    status: "published",
    title: "Owner approved title",
    revision: 2,
  });
  expect((await podcast.snapshot()).stats.total).toBe(1);
});

it("rejects forged publication metadata, incomplete uploads, and another show's assets", async () => {
  const podcast = await fixture();
  await fixture("other-show");
  const client = await connect();

  const session = Schema.decodeUnknownSync(legacyUpload)(
    mcpData(
      await client.callTool({
        name: "prepare_episode_upload",
        arguments: { slug: "agent-show", type: "audio/mpeg", bytes: 8 },
      }),
    ),
  );

  const args = {
    slug: "agent-show",
    key: session.key,
    uploadId: session.uploadId,
    metadata: { title: "Draft" },
  };

  expect((await client.callTool({ name: "submit_episode_draft", arguments: args })).isError).toBe(
    true,
  );
  const complete = await upload(client);
  const valid = { ...args, key: complete.key, uploadId: complete.uploadId };
  expect(
    (
      await client.callTool({
        name: "submit_episode_draft",
        arguments: {
          ...valid,
          metadata: { title: "Bypass", status: "published", publishAt: new Date().toISOString() },
        },
      })
    ).isError,
  ).toBe(true);
  expect(
    (
      await client.callTool({
        name: "submit_episode_draft",
        arguments: { ...valid, slug: "other-show" },
      })
    ).isError,
  ).toBe(true);

  const ownerUpload = await request("/api/shows/agent-show/uploads", "POST", {
    type: "audio/mpeg",
    bytes: 8,
  });

  const owner = Schema.decodeUnknownSync(
    Schema.Struct({ key: Schema.String, uploadId: Schema.String }),
  )(await ownerUpload.json());

  const forged = await request(
    `/api/agent/shows/agent-show/uploads/complete?${new URLSearchParams({ key: owner.key, uploadId: owner.uploadId }).toString()}`,
    "POST",
    [{ partNumber: 1, etag: "fake" }],
    agent,
  );

  expect(forged.status).toBe(403);
  expect((await podcast.snapshot()).stats.total).toBe(0);
});

it("accepts legacy Streamable HTTP clients without allocating a server session", async () => {
  const initialized = await send({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "legacy-client", version: "1" },
    },
  });

  expect(initialized.status).toBe(200);
  expect(initialized.headers.has("Mcp-Session-Id")).toBe(false);
  expect(await initialized.text()).toContain('"serverInfo"');
  const listed = await send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  expect(listed.status).toBe(200);
  expect(await listed.text()).toContain("submit_episode_draft");
});

it("offers read-only distribution checks and submission links without expanding agent permissions", async () => {
  await fixture();
  const client = await connect();

  const response = Schema.decodeUnknownSync(outputs.get_distribution)(
    mcpData(await client.callTool({ name: "get_distribution", arguments: { slug: "agent-show" } })),
  );

  expect(response.ready).toBe(false);
  expect(response.providers.map((p) => p.id)).toEqual([
    "apple",
    "spotify",
    "amazon",
    "podcast_index",
  ]);
  expect(response.studioUrl).toBe(`${origin}/?show=agent-show&view=distribution`);
  expect(
    (
      await request(
        "/api/shows/agent-show/distribution/podcast_index/submit",
        "POST",
        { revision: 0 },
        agent,
      )
    ).status,
  ).toBe(401);
  expect((await client.listTools()).tools.some((t) => t.name === "submit_distribution")).toBe(
    false,
  );
});

it("publishes a new podcast entirely through scoped MCP and binary transfer, with no studio", async () => {
  const slug = "mcp-headless";

  const grantResponse = await request("/api/v1/create_grant", "POST", {
    shows: [slug],
    capabilities: [
      "podcasts:read",
      "podcasts:create",
      "drafts:write",
      "assets:upload",
      "assets:preview",
      "releases:prepare",
      "releases:publish",
    ],
    idempotencyKey: crypto.randomUUID(),
  });

  const grant = (await operationData("create_grant", grantResponse)).value;
  const client = await connect(grant.token);

  const call = async <K extends Operation>(name: K, args: EncodedInput<K>) => {
    const response = await client.callTool({ name, arguments: args });
    expect(response.isError, JSON.stringify(response)).not.toBe(true);

    return commandData(name, { value: mcpData(response) }).value;
  };

  await call("create_podcast", { slug, title: "MCP show", idempotencyKey: key() });

  const upload = async (type: Asset["type"], bytes: Uint8Array) => {
    const session = await call("prepare_upload", {
      slug,
      type,
      bytes: bytes.length,
      idempotencyKey: key(),
    });

    const part = await exports.default.fetch(`${session.partUrl}&part=1`, {
      method: "PUT",
      headers: { "Content-Length": String(bytes.length) },
      body: bytes,
    });

    expect(part.status).toBe(200);

    const completed = await exports.default.fetch(session.completeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify([await part.json()]),
    });

    expect(completed.status, await completed.clone().text()).toBe(200);

    return Schema.decodeUnknownSync(Asset)(await completed.json());
  };

  const cover = await upload(
    "image/png",
    Uint8Array.from(atob(coverBase64.trim()), (c) => c.charCodeAt(0)),
  );

  const audio = await upload("audio/mpeg", new TextEncoder().encode("ID3audio"));

  const show = await call("save_podcast", {
    slug,
    revision: 1,
    show: {
      title: "MCP show",
      description: "Headless MCP publication",
      author: "Owner",
      email: "owner@example.com",
      cover,
    },
    idempotencyKey: key(),
  });

  const episode = await call("save_episode", {
    slug,
    id: key(),
    revision: 0,
    episode: { title: "MCP episode", audio },
    idempotencyKey: key(),
  });

  const release = await call("prepare_release", {
    slug,
    showRevision: show.revision,
    episodeId: episode.id,
    episodeRevision: episode.revision,
    expectedShow: null,
    expectedEpisode: null,
    idempotencyKey: key(),
  });

  await call("publish_release", { slug, releaseId: release.id, idempotencyKey: key() });
  await runDurableObjectAlarm(env.PODCASTS.getByName(slug));
  expect((await call("get_release", { slug, releaseId: release.id })).status).toBe("completed");
  const feed = await publishedText(`shows/${slug}/feed.xml`);
  expect(feed).toContain("MCP episode");
  expect(feed).toContain(episode.guid);
  expect(await env.PUBLIC.head(publicKey(audio.key))).not.toBeNull();
  const viewCatalog = await call("list_views", {});
  expect(viewCatalog.views).toHaveLength(7);
  assert.ok(viewCatalog.design);
  expect(viewCatalog.design.recipes.some((r) => r.id === "distribution")).toBe(true);
  expect(viewCatalog.design.rules.join(" ")).toContain("Kumo Text");

  const distributionRecipe = viewCatalog.design.recipes.find((r) => r.id === "distribution");

  assert.ok(distributionRecipe);
  expect(distributionRecipe.maturity).toBe("tested");
  expect(distributionRecipe.implementation).toBe("@podstead/ui#DistributionRecipe");
  expect(distributionRecipe.testedStates).toContain("conflict");
  expect(distributionRecipe.evidence).toContain("test/browser/ui-guardrails.spec.ts");
  expect(viewCatalog.design.generationPolicy).toContain("A local coding agent can compose");
  expect(viewCatalog.design.generationPolicy).toContain("@podstead/sdk and @podstead/ui");
  expect(viewCatalog.design.generationPolicy).toContain("not generated source");
  expect((await call("open_view", { slug, view: "distribution" })).url).toContain(
    "view=distribution",
  );
  const opened = await call("open_view", { slug, view: "episode-review", id: episode.id });
  expect(opened.url).toContain("/task/index.html");
  expect(
    (await client.listTools()).tools.find((t) => t.name === "get_episode")?._meta,
  ).toBeUndefined();
});
