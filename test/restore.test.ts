import { env, exports } from "cloudflare:workers";
import { reset, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, expect, it } from "vitest";
import type { Operation } from "@podstead/contracts";
import { operationData } from "./operation-response";

afterEach(reset);

const op = async <K extends Operation, T>(name: K, input: T, token?: string) => {
  const headers = new Headers({
    "Content-Type": "application/json",
    Origin: "http://localhost:8787",
  });

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await exports.default.fetch(`http://localhost:8787/api/v1/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify(input),
  });

  return {
    status: response.status,
    data: await operationData(name, response),
  };
};

const key = () => crypto.randomUUID();

const stripBuildDate = (xml: string) => xml.replace(/<lastBuildDate>.*?<\/lastBuildDate>/, "");

async function exportNdjson(slug: string) {
  const lines = [JSON.stringify({ format: 3, slug })];
  let cursor: number | null = 0;
  let version: string | undefined;

  while (cursor !== null) {
    const input: { slug: string; after: number; version?: string } = version
      ? { slug, after: cursor, version }
      : { slug, after: cursor };

    const page = await op("export_metadata", input);
    expect(page.status).toBe(200);
    version = page.data.value.version;

    for (const record of page.data.value.records) {
      lines.push(JSON.stringify(record));
    }

    cursor = page.data.value.next;
  }

  return `${lines.join("\n")}\n`;
}

async function publishPending(slug: string) {
  const stub = env.PODCASTS.getByName(slug);

  for (let attempt = 0; attempt < 5; attempt++) {
    await runDurableObjectAlarm(stub);
    const releases = await op("list_releases", { slug });

    const pending = releases.data.value.items.filter((item) =>
      ["queued", "scheduled", "publishing"].includes(item.status),
    );

    if (!pending.length) {
      return;
    }
  }
}

async function createPublishedShow(slug = "restore-show") {
  const podcastGuid = "917393e3-1b1e-5cef-ace4-edaa54e1f810";
  await op("create_podcast", { slug, title: "Restore Show", idempotencyKey: key() });
  const coverKey = `uploads/${slug}/${key()}.png`;
  const nativeAudioKey = `uploads/${slug}/${key()}.mp3`;
  const importedAudioKey = `uploads/${slug}/${key()}.mp3`;
  const cover = { key: coverKey, type: "image/png" as const, bytes: 5 };
  const nativeAudio = { key: nativeAudioKey, type: "audio/mpeg" as const, bytes: 5 };
  const importedAudio = { key: importedAudioKey, type: "audio/mpeg" as const, bytes: 5 };

  await env.PRIVATE.put(cover.key, "image", { httpMetadata: { contentType: cover.type } });
  await env.PRIVATE.put(nativeAudio.key, "ID3aa", {
    httpMetadata: { contentType: nativeAudio.type },
  });
  await env.PRIVATE.put(importedAudio.key, "ID3bb", {
    httpMetadata: { contentType: importedAudio.type },
  });

  const show = (
    await op("save_podcast", {
      slug,
      revision: 1,
      idempotencyKey: key(),
      show: {
        title: "Restore Show",
        description: "Show ready for backup and restore.",
        author: "Host",
        email: "host@example.com",
        cover,
        publicPages: true,
        podcastGuid,
      },
    })
  ).data.value;

  const nativeEpisode = (
    await op("save_episode", {
      slug,
      id: "ep-native",
      revision: 0,
      idempotencyKey: key(),
      episode: {
        title: "Native Episode",
        description: "Recorded directly.",
        audio: nativeAudio,
        duration: 120,
        markers: [{ id: "intro", offset: 0, title: "Intro" }],
      },
    })
  ).data.value;

  const importedEpisode = (
    await op("import_episode", {
      slug,
      idempotencyKey: key(),
      source: {
        feedUrl: "https://old.example.com/feed.xml",
        guid: "https://old.example.com/episodes/1",
        guidIsPermaLink: true,
        publishedAt: "2024-05-01T12:00:00Z",
        enclosureUrl: "https://old.example.com/audio/1.mp3",
        bytes: 5,
        type: "audio/mpeg",
      },
      episode: {
        title: "Imported Episode",
        description: "Migrated from old host.",
        audio: importedAudio,
        duration: 240,
      },
    })
  ).data.value;

  const firstRelease = (
    await op("prepare_release", {
      slug,
      showRevision: show.revision,
      episodeId: nativeEpisode.id,
      episodeRevision: nativeEpisode.revision,
      expectedShow: null,
      expectedEpisode: null,
      idempotencyKey: key(),
    })
  ).data.value;

  await op("publish_release", { slug, releaseId: firstRelease.id, idempotencyKey: key() });
  await publishPending(slug);

  const secondRelease = (
    await op("prepare_release", {
      slug,
      showRevision: null,
      episodeId: importedEpisode.id,
      episodeRevision: importedEpisode.revision,
      expectedShow: show.revision,
      expectedEpisode: null,
      idempotencyKey: key(),
    })
  ).data.value;

  await op("publish_release", { slug, releaseId: secondRelease.id, idempotencyKey: key() });
  await publishPending(slug);

  const ndjson = await exportNdjson(slug);
  const originalPodcast = (await op("get_podcast", { slug })).data.value;
  const originalFeedObject = await env.PUBLIC.get(`shows/${slug}/feed.xml`);
  const originalFeed = originalFeedObject ? await originalFeedObject.text() : "";

  const publicAssets = [
    { key: coverKey.replace(/^uploads\//, "media/"), body: "image", type: cover.type },
    {
      key: nativeAudioKey.replace(/^uploads\//, "media/"),
      body: "ID3aa",
      type: nativeAudio.type,
    },
    {
      key: importedAudioKey.replace(/^uploads\//, "media/"),
      body: "ID3bb",
      type: importedAudio.type,
    },
  ];

  return {
    slug,
    podcastGuid,
    nativeEpisode,
    importedEpisode,
    ndjson,
    originalPodcast,
    originalFeed,
    publicAssets,
  };
}

async function seedPublicAssets(
  assets: ReadonlyArray<{ key: string; body: string; type: string }>,
) {
  for (const asset of assets) {
    await env.PUBLIC.put(asset.key, asset.body, {
      httpMetadata: {
        contentType: asset.type,
        cacheControl: "public, max-age=31536000, immutable",
      },
    });
  }
}

it("round-trips a published show through export_metadata and restore_podcast", async () => {
  const exported = await createPublishedShow("roundtrip-show");
  await reset();
  await seedPublicAssets(exported.publicAssets);

  const restored = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: exported.ndjson,
    dryRun: false,
    createdAt: "2026-01-01T00:00:00Z",
  });

  expect(restored.status).toBe(200);
  expect(restored.data.value.dryRun).toBe(false);
  expect(restored.data.value.feedRegenerated).toBe(true);
  expect(restored.data.value.pageRegenerated).toBe(true);
  expect(restored.data.value.counts.config).toBe(1);
  expect(restored.data.value.counts.episodes).toBe(2);
  expect(restored.data.value.verifiedAssets.slice().sort()).toEqual(
    exported.publicAssets.map((asset) => asset.key).sort(),
  );

  const listed = await op("list_podcasts", {});
  expect(listed.data.value.items).toEqual([
    { slug: exported.slug, createdAt: "2026-01-01T00:00:00Z" },
  ]);

  const after = (await op("get_podcast", { slug: exported.slug })).data.value;
  expect(after.show.podcastGuid).toBe(exported.podcastGuid);
  expect(after.manifest).toEqual(exported.originalPodcast.manifest);

  const restoredNative = after.episodes.find((ep) => ep.id === exported.nativeEpisode.id);
  const restoredImported = after.episodes.find((ep) => ep.id === exported.importedEpisode.id);
  expect(restoredNative?.guid).toBe(exported.nativeEpisode.guid);
  expect(restoredImported?.guid).toBe(exported.importedEpisode.guid);
  expect(restoredImported?.importedSource?.guidIsPermaLink).toBe(true);
  expect(restoredImported?.importedSource?.publishedAt).toBe(
    exported.importedEpisode.importedSource?.publishedAt,
  );

  const revision = await op("get_revision", {
    slug: exported.slug,
    kind: "show",
    id: exported.slug,
    revision: 2,
  });

  expect(revision.status).toBe(200);

  const regeneratedFeedObject = await env.PUBLIC.get(`shows/${exported.slug}/feed.xml`);
  expect(regeneratedFeedObject).not.toBeNull();
  const regeneratedFeed = regeneratedFeedObject ? await regeneratedFeedObject.text() : "";
  expect(regeneratedFeed).toContain(`<podcast:guid>${exported.podcastGuid}</podcast:guid>`);
  expect(regeneratedFeed).toContain(
    `<guid isPermaLink="false">${exported.nativeEpisode.guid}</guid>`,
  );
  expect(regeneratedFeed).toContain(
    `<guid isPermaLink="true">${exported.importedEpisode.guid}</guid>`,
  );
  expect(regeneratedFeed).toContain(
    `<pubDate>${new Date("2024-05-01T12:00:00Z").toUTCString()}</pubDate>`,
  );

  expect(stripBuildDate(regeneratedFeed)).toBe(stripBuildDate(exported.originalFeed));

  const regeneratedPage = await env.PUBLIC.head(`shows/${exported.slug}/index.html`);
  expect(regeneratedPage).not.toBeNull();

  const regeneratedChapters = await env.PUBLIC.head(
    `shows/${exported.slug}/chapters/${exported.nativeEpisode.id}-${exported.nativeEpisode.revision}.json`,
  );

  expect(regeneratedChapters).not.toBeNull();
});

it("verifies everything without mutating DO, Directory, or R2 when dryRun is true", async () => {
  const exported = await createPublishedShow("dryrun-show");
  await reset();
  await seedPublicAssets(exported.publicAssets);

  const check = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: exported.ndjson,
    dryRun: true,
  });

  expect(check.status).toBe(200);
  expect(check.data.value.dryRun).toBe(true);
  expect(check.data.value.feedRegenerated).toBe(true);
  expect(check.data.value.counts.episodes).toBe(2);
  expect(check.data.value.verifiedAssets.length).toBe(exported.publicAssets.length);

  expect((await op("list_podcasts", {})).data.value.items).toEqual([]);
  expect((await op("get_podcast", { slug: exported.slug })).status).toBe(404);
  expect(await env.PUBLIC.head(`shows/${exported.slug}/feed.xml`)).toBeNull();

  const live = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: exported.ndjson,
    dryRun: false,
  });

  expect(live.status).toBe(200);
});

it("rejects restore on a non-empty show DO", async () => {
  const exported = await createPublishedShow("non-empty-show");

  const live = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: exported.ndjson,
    dryRun: false,
  });

  expect(live.status).toBe(409);
  expect(live.data.error?.code).toBe("Conflict");

  const dry = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: exported.ndjson,
    dryRun: true,
  });

  expect(dry.status).toBe(409);
  expect(dry.data.error?.code).toBe("Conflict");
});

it("rejects restore when a public_assets key is missing from PUBLIC R2 without writing partial state", async () => {
  const exported = await createPublishedShow("missing-asset-show");
  await reset();
  const [missing, ...present] = exported.publicAssets;
  await seedPublicAssets(present);

  const failed = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: exported.ndjson,
    dryRun: false,
  });

  expect(failed.status).toBe(412);
  expect(failed.data.error?.code).toBe("Precondition");
  expect(failed.data.error?.message).toContain(missing.key);
  expect((await op("list_podcasts", {})).data.value.items).toEqual([]);
  expect(await env.PUBLIC.head(`shows/${exported.slug}/feed.xml`)).toBeNull();

  await seedPublicAssets([missing]);

  const succeeded = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: exported.ndjson,
    dryRun: false,
  });

  expect(succeeded.status).toBe(200);
});

it("rejects corrupt or mismatched NDJSON payloads", async () => {
  const exported = await createPublishedShow("corrupt-show");
  await reset();
  await seedPublicAssets(exported.publicAssets);

  const wrongSlug = await op("restore_podcast", {
    slug: "other-show",
    ndjson: exported.ndjson,
    dryRun: false,
  });

  expect(wrongSlug.status).toBe(400);
  expect(wrongSlug.data.error?.code).toBe("Validation");

  const badFormat = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: `${JSON.stringify({ format: 2, slug: exported.slug })}\n`,
    dryRun: false,
  });

  expect(badFormat.status).toBe(400);
  expect(badFormat.data.error?.code).toBe("Validation");

  const malformed = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: `${JSON.stringify({ format: 3, slug: exported.slug })}\n{not-json}\n`,
    dryRun: false,
  });

  expect(malformed.status).toBe(400);
  expect(malformed.data.error?.code).toBe("Validation");

  const unknownTable = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: `${JSON.stringify({ format: 3, slug: exported.slug })}\n${JSON.stringify({ table: "unknown_table", values: {} })}\n`,
    dryRun: false,
  });

  expect(unknownTable.status).toBe(400);
  expect(unknownTable.data.error?.code).toBe("Validation");
});

it("rejects non-owner and scoped agent callers with 403", async () => {
  const exported = await createPublishedShow("auth-show");
  await reset();
  await seedPublicAssets(exported.publicAssets);

  const grant = (
    await op("create_grant", {
      shows: [exported.slug],
      capabilities: [
        "podcasts:read",
        "podcasts:create",
        "drafts:write",
        "assets:upload",
        "releases:prepare",
        "releases:publish",
      ],
      idempotencyKey: key(),
    })
  ).data.value;

  const denied = await op(
    "restore_podcast",
    {
      slug: exported.slug,
      ndjson: exported.ndjson,
      dryRun: false,
    },
    grant.token,
  );

  expect(denied.status).toBe(403);
  expect(denied.data.error?.code).toBe("Forbidden");
});
