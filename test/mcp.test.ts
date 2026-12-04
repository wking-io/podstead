import { assert } from "vitest";
import { publishedText } from "./published";
import { Schema } from "effect";
import { Asset } from "../packages/contracts/src/index";
import type { Operation, EncodedInput } from "../packages/contracts/src/index";
import { commandData, operationData } from "./operation-response";
import { mcpData } from "./mcp-response";
import coverBase64 from "./fixtures/cover.base64?raw";
import { env, exports } from "cloudflare:workers";
import { reset, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, expect, it } from "vitest";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { publicKey } from "../src/model";
import worker from "../apps/worker/package.json" with { type: "json" };

const key = () => crypto.randomUUID();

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

async function connect(token: string) {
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

it("reports the worker package version in discovery, MCP and capabilities", async () => {
  const discovery: unknown = await (await request("/")).json();
  expect(discovery).toMatchObject({ version: worker.version });

  const capabilities = await operationData(
    "capabilities",
    await request("/api/v1/capabilities", "POST", {}),
  );

  expect(capabilities.value.version).toBe(worker.version);

  const grantResponse = await request("/api/v1/create_grant", "POST", {
    shows: ["version-show"],
    idempotencyKey: key(),
  });

  const client = await connect((await operationData("create_grant", grantResponse)).value.token);
  expect(client.getServerVersion()?.version).toBe(worker.version);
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
  expect(client.getInstructions()).toContain("ask the user to confirm the hostnames");
  expect(client.getInstructions()).toContain("podcasts.example.com for public feeds");
  expect(client.getInstructions()).toContain("#choosing-your-hostnames");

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
  expect(feed).toContain(`<copyright>© ${new Date().getUTCFullYear()} Owner</copyright>`);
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
  expect(client.getInstructions()).not.toContain("prepare_ui_feedback");

  const patchedShow = await call("save_podcast", {
    slug,
    revision: show.revision,
    show: { description: "Patched description" },
    idempotencyKey: key(),
  });

  expect(patchedShow.title).toBe("MCP show");
  expect(patchedShow.author).toBe("Owner");
  expect(patchedShow.cover).toEqual(cover);
  expect(patchedShow.description).toBe("Patched description");

  const withMarkers = await call("save_episode", {
    slug,
    id: episode.id,
    revision: episode.revision,
    episode: {
      duration: 60,
      markers: [{ id: "ch-1", offset: 5, title: "Intro" }],
    },
    idempotencyKey: key(),
  });

  expect(withMarkers.title).toBe("MCP episode");
  expect(withMarkers.audio).toEqual(audio);
  expect(withMarkers.markers).toHaveLength(1);

  const patchedEpisode = await call("save_episode", {
    slug,
    id: episode.id,
    revision: withMarkers.revision,
    episode: { description: "Updated notes" },
    idempotencyKey: key(),
  });

  expect(patchedEpisode.title).toBe("MCP episode");
  expect(patchedEpisode.audio).toEqual(audio);
  expect(patchedEpisode.markers).toHaveLength(1);
  expect(patchedEpisode.description).toBe("Updated notes");
});
