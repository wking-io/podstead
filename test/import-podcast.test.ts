import { Effect } from "effect";
import { afterEach, expect, it, assert } from "vitest";
import { env, exports } from "cloudflare:workers";
import { reset, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Schema } from "effect";
import type { EncodedInput, Operation } from "@podstead/contracts";
import { Episode, EpisodeInput, outputs, importedEpisodeId } from "@podstead/contracts";
import { inspectFeed, compareFeeds } from "../packages/cli/src/feed-import";
import { operationData } from "./operation-response";
import { mcpData } from "./mcp-response";
import sourceXml from "./fixtures/migration.xml?raw";

const origin = "http://localhost:8787";

const ImportAudit = Schema.Struct({
  operation: Schema.String,
  ownerConfirmation: Schema.optionalKey(Schema.Json),
});

const key = () => crypto.randomUUID();

const clients: Array<Client> = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await reset();
});

async function op<K extends Operation, T>(name: K, input: T, token?: string) {
  const headers = new Headers({ "Content-Type": "application/json", Origin: origin });

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await exports.default.fetch(`${origin}/api/v1/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify(input),
  });

  return { status: response.status, data: await operationData(name, response) };
}

async function fixture() {
  const slug = "migration-test";
  const feed = await Effect.runPromise(inspectFeed(sourceXml, "https://old.example.com/feed.xml"));
  await op("create_podcast", { slug, title: feed.show.title, idempotencyKey: key() });
  const cover = { key: `uploads/${slug}/${key()}.png`, type: "image/png", bytes: 5 };
  const audio = { key: `uploads/${slug}/${key()}.mp3`, type: "audio/mpeg", bytes: 5 };
  await env.PRIVATE.put(cover.key, "image", { httpMetadata: { contentType: cover.type } });
  await env.PRIVATE.put(audio.key, "ID3xx", { httpMetadata: { contentType: audio.type } });

  const transcriptFile = {
    key: `uploads/${slug}/${key()}.srt`,
    type: "application/x-subrip" as const,
    bytes: 31,
  };

  await env.PRIVATE.put(transcriptFile.key, "1\n00:00:00,000 --> 00:00:01,000", {
    httpMetadata: { contentType: transcriptFile.type },
  });

  const transcripts = feed.episodes[0].transcripts.map(({ language, captions }) => ({
    file: transcriptFile,
    language,
    captions,
  }));

  const show = (
    await op("save_podcast", {
      slug,
      revision: 1,
      show: { ...feed.show, cover },
      idempotencyKey: key(),
    })
  ).data.value;

  const input = {
    slug,
    source: feed.episodes[0].source,
    episode: { ...feed.episodes[0].episode, audio, transcripts },
    idempotencyKey: key(),
  };

  return { slug, feed, show, input, transcripts };
}

it("imports private drafts idempotently and rejects conflicting GUID reimports", async () => {
  const { slug, input } = await fixture();
  const imported = (await op("import_episode", input)).data.value;
  expect(imported.id).toBe(await Effect.runPromise(importedEpisodeId("0001")));
  expect(imported.guid).toBe("0001");
  expect(imported.importedSource?.publishedAt).toBe("2018-01-02T14:30:00.000Z");
  expect((await op("import_episode", input)).data.value).toEqual(imported);
  expect((await op("import_episode", { ...input, idempotencyKey: key() })).data.value).toEqual(
    imported,
  );
  expect((await op("get_podcast", { slug })).data.value.episodes).toHaveLength(1);
  expect(await env.PUBLIC.get(`shows/${slug}/feed.xml`)).toBeNull();

  const changed = await op("import_episode", {
    ...input,
    idempotencyKey: key(),
    episode: { ...input.episode, title: "Changed" },
  });

  expect(changed.status).toBe(409);
  expect(
    (await op("import_episode", { ...input, source: { ...input.source, bytes: 6 } })).status,
  ).toBe(400);
  expect(
    (
      await op("import_episode", {
        ...input,
        source: { ...input.source, publishedAt: "2099-01-01T00:00:00Z" },
      })
    ).status,
  ).toBe(400);
});

it("refuses locked sources until the owner confirms, and audits the confirmation", async () => {
  const { slug, input } = await fixture();
  const snapshot = "a".repeat(64);

  const locked = {
    ...input,
    source: { ...input.source, lock: { ownerEmail: "owner@example.com" } },
  };

  const refused = await op("import_episode", locked);
  expect(refused.status).toBe(412);
  expect(refused.data.error?.message).toMatch(/Unlock it at the current host.*confirm ownership/);

  const confirmed = (email: string) => ({
    ...locked,
    idempotencyKey: key(),
    source: {
      ...locked.source,
      lock: { ownerEmail: "owner@example.com", confirmedOwner: { email, snapshot } },
    },
  });

  expect((await op("import_episode", confirmed("someone@example.com"))).status).toBe(403);

  const imported = (await op("import_episode", confirmed("Owner@Example.com"))).data.value;
  expect(imported.importedSource).toEqual(input.source);

  const audits = await runInDurableObject(env.PODCASTS.getByName(slug), (_, state) =>
    state.storage.sql
      .exec<{ document: string }>("SELECT document FROM audit_records")
      .toArray()
      .map((row) => Schema.decodeUnknownSync(Schema.fromJsonString(ImportAudit))(row.document))
      .filter((audit) => audit.operation === "import_episode"),
  );

  expect(audits[0]?.ownerConfirmation).toEqual({
    email: "Owner@Example.com",
    snapshot,
    feedUrl: input.source.feedUrl,
  });
});

const feedXml = async (slug: string) => {
  const object = await env.PUBLIC.get(`shows/${slug}/feed.xml`);
  assert(object);

  return object.text();
};

it("publishes original identity/date/HTML and retains them through corrections and retries", async () => {
  const { slug, feed, show, input } = await fixture();
  const episode = (await op("import_episode", input)).data.value;

  const release = (
    await op("prepare_release", {
      slug,
      showRevision: show.revision,
      episodeId: episode.id,
      episodeRevision: episode.revision,
      expectedShow: null,
      expectedEpisode: null,
      idempotencyKey: key(),
    })
  ).data.value;

  const publish = { slug, releaseId: release.id, idempotencyKey: key() };
  await op("publish_release", publish);
  await runDurableObjectAlarm(env.PODCASTS.getByName(slug));
  const object = await env.PUBLIC.get(`shows/${slug}/feed.xml`);
  assert(object);
  const xml = await object.text();

  const target = await Effect.runPromise(
    inspectFeed(xml, `https://new.example.com/shows/${slug}/feed.xml`),
  );

  expect(compareFeeds(feed, target)).toEqual([]);
  expect(xml).toContain(
    '<itunes:category text="Comedy"><itunes:category text="Improv"/></itunes:category><itunes:category text="Kids &amp; Family"><itunes:category text="Parenting"/></itunes:category>',
  );
  expect(xml).toContain("<copyright>© 2018 Will King</copyright>");
  expect(xml).toContain('<guid isPermaLink="false">0001</guid>');
  expect(xml).toContain("<itunes:new-feed-url>");
  expect(xml).toContain(
    '<podcast:contentLink href="https://www.youtube.com/watch?v=T_QNF44ui34&amp;t=5">Watch on YouTube</podcast:contentLink>',
  );
  expect(target.show.podcastGuid).toBe(feed.show.podcastGuid);
  expect(target.lock).toEqual({ locked: true, ownerEmail: "owner@example.com" });
  await op("publish_release", publish);

  const corrected = (
    await op("save_episode", {
      slug,
      id: episode.id,
      revision: episode.revision,
      episode: { ...Schema.decodeUnknownSync(EpisodeInput)(episode), title: "Correction" },
      idempotencyKey: key(),
    })
  ).data.value;

  expect(corrected.importedSource).toEqual(episode.importedSource);

  const newAudio = { key: `uploads/${slug}/${key()}.mp3`, type: "audio/mpeg", bytes: 5 };
  await env.PRIVATE.put(newAudio.key, "ID3xx", { httpMetadata: { contentType: newAudio.type } });

  const draft = (
    await op("save_episode", {
      slug,
      id: key(),
      revision: 0,
      episode: { title: "New episode", audio: newAudio, duration: 10 },
      idempotencyKey: key(),
    })
  ).data.value;

  const correction = (
    await op("prepare_release", {
      slug,
      episodeId: episode.id,
      episodeRevision: corrected.revision,
      expectedShow: show.revision,
      expectedEpisode: episode.revision,
      idempotencyKey: key(),
    })
  ).data.value;

  await op("publish_release", { slug, releaseId: correction.id, idempotencyKey: key() });
  await runDurableObjectAlarm(env.PODCASTS.getByName(slug));
  expect((await op("get_episode", { slug, id: episode.id })).data.value.publishedAt).toBe(
    input.source.publishedAt,
  );
  expect(await feedXml(slug)).toContain("<copyright>© 2018 Will King</copyright>");

  const newRelease = (
    await op("prepare_release", {
      slug,
      episodeId: draft.id,
      episodeRevision: draft.revision,
      expectedShow: show.revision,
      expectedEpisode: null,
      idempotencyKey: key(),
    })
  ).data.value;

  await op("publish_release", { slug, releaseId: newRelease.id, idempotencyKey: key() });
  await runDurableObjectAlarm(env.PODCASTS.getByName(slug));
  expect(await feedXml(slug)).toContain(
    `<copyright>© ${new Date().getUTCFullYear()} Will King</copyright>`,
  );
});

it("adds content links and transcripts to an imported draft without changing its GUID or date", async () => {
  const { slug, feed, input, transcripts } = await fixture();

  const imported = (
    await op("import_episode", {
      ...input,
      episode: { ...input.episode, contentLinks: [], transcripts: [] },
    })
  ).data.value;

  const patch = (revision: number, episode: EncodedInput<"save_episode">["episode"]) =>
    op("save_episode", { slug, id: imported.id, revision, episode, idempotencyKey: key() });

  const rejected = await patch(imported.revision, {
    contentLinks: [{ href: "http://www.youtube.com/watch?v=x", label: "" }],
  });

  expect(rejected.status).toBe(400);

  const links = feed.episodes[0].episode.contentLinks;
  const linked = (await patch(imported.revision, { contentLinks: links })).data.value;
  const transcribed = (await patch(linked.revision, { transcripts })).data.value;

  expect(transcribed).toMatchObject({
    guid: imported.guid,
    createdAt: imported.createdAt,
    importedSource: imported.importedSource,
    title: imported.title,
    audio: imported.audio,
    contentLinks: links,
    transcripts,
  });
});

it("exposes import through remote MCP without granting publication", async () => {
  const { slug, input } = await fixture();
  const grant = (await op("create_grant", { shows: [slug], idempotencyKey: key() })).data.value;
  const client = new Client({ name: "migration-test", version: "1" });
  clients.push(client);
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${grant.token}`, Host: "localhost:8787" } },
      fetch: (request, init) => exports.default.fetch(new Request(request, init)),
    }),
  );
  expect((await client.listTools()).tools.map((tool) => tool.name)).toContain("import_episode");

  const imported = Schema.decodeUnknownSync(Episode)(
    mcpData(await client.callTool({ name: "import_episode", arguments: input })),
  );

  expect(imported.guid).toBe("0001");

  const release = Schema.decodeUnknownSync(outputs.prepare_release)(
    mcpData(
      await client.callTool({
        name: "prepare_release",
        arguments: {
          slug,
          episodeId: imported.id,
          episodeRevision: imported.revision,
          showRevision: 2,
          expectedShow: null,
          expectedEpisode: null,
          idempotencyKey: key(),
        },
      }),
    ),
  );

  expect(
    (
      await op(
        "publish_release",
        { slug, releaseId: release.id, idempotencyKey: key() },
        grant.token,
      )
    ).status,
  ).toBe(403);
  expect(
    (await op("import_episode", { ...input, slug: "outside-scope" }, grant.token)).status,
  ).toBe(403);
});

it("rejects a source GUID already used by an episode created before the importer", async () => {
  const { slug, input } = await fixture();

  const existing = (
    await op("save_episode", {
      slug,
      id: key(),
      revision: 0,
      episode: input.episode,
      idempotencyKey: key(),
    })
  ).data.value;

  const audio = { ...input.episode.audio, key: `uploads/${slug}/${key()}.mp3` };
  await env.PRIVATE.put(audio.key, "ID3xx", { httpMetadata: { contentType: audio.type } });

  const attempted = await op("import_episode", {
    ...input,
    source: { ...input.source, guid: existing.guid },
    episode: { ...input.episode, audio },
  });

  expect(attempted.status).toBe(409);
  expect((await op("get_podcast", { slug })).data.value.episodes).toHaveLength(1);
});
