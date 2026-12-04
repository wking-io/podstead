import { createHash } from "node:crypto";
import { env, exports } from "cloudflare:workers";
import { reset, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import type { Actor, Operation } from "@podstead/contracts";
import legacyBackup from "./fixtures/legacy-backup.ndjson?raw";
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

const owner: Actor = { id: "owner@example.com", kind: "owner", source: "api", grants: [] };

async function backupDigest(ndjson: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ndjson));

  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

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
  const transcriptBody = "WEBVTT\n\n00:00.000 --> 00:01.000\nIntro\n";

  const transcript = {
    key: `uploads/${slug}/${key()}.vtt`,
    type: "text/vtt" as const,
    bytes: transcriptBody.length,
  };

  await env.PRIVATE.put(transcript.key, transcriptBody, {
    httpMetadata: { contentType: transcript.type },
  });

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
        categories: [
          { category: "Comedy", subcategory: "Improv" },
          { category: "Kids & Family", subcategory: "Parenting" },
        ],
        copyrightNotice: { mode: "automatic", holder: "Host" },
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
        contentLinks: [{ href: "https://video.example.com/native?a=1&b=2", label: "Watch <live>" }],
        transcripts: [{ file: transcript, language: "en-US", captions: true }],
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
    {
      key: transcript.key.replace(/^uploads\//, "media/"),
      body: transcriptBody,
      type: transcript.type,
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
  expect(restored.data.value).toMatchObject({
    dryRun: false,
    feedRegenerated: true,
    pageRegenerated: true,
  });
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
  expect(after.show.categories).toEqual(exported.originalPodcast.show.categories);
  expect(after.show.categories).toHaveLength(2);
  expect(after.show.copyrightNotice).toEqual({ mode: "automatic", holder: "Host" });
  expect(after.manifest).toEqual(exported.originalPodcast.manifest);

  const restoredNative = after.episodes.find((ep) => ep.id === exported.nativeEpisode.id);
  const restoredImported = after.episodes.find((ep) => ep.id === exported.importedEpisode.id);
  expect(restoredNative?.guid).toBe(exported.nativeEpisode.guid);
  expect(restoredNative?.contentLinks).toEqual(exported.nativeEpisode.contentLinks);
  expect(restoredNative?.transcripts).toEqual(exported.nativeEpisode.transcripts);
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
    '<podcast:contentLink href="https://video.example.com/native?a=1&amp;b=2">Watch &lt;live&gt;</podcast:contentLink>',
  );
  expect(regeneratedFeed).toMatch(
    /<podcast:transcript url="[^"]+\/media\/roundtrip-show\/[a-f0-9-]{36}\.vtt" type="text\/vtt" language="en-US" rel="captions"\/>/,
  );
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
  expect(check.data.value).toMatchObject({ dryRun: true, wouldRegenerateFeed: true });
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

it("finishes a restore on re-run after it stopped between the claim and the data write", async () => {
  const exported = await createPublishedShow("claimed-show");
  await reset();
  const [missing, ...present] = exported.publicAssets;
  await seedPublicAssets(present);

  const stopped = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: exported.ndjson,
    dryRun: false,
    createdAt: "2026-01-01T00:00:00Z",
  });

  expect(stopped.status).toBe(412);

  const taken = await op("create_podcast", {
    slug: exported.slug,
    title: "Other Show",
    idempotencyKey: key(),
  });

  expect(taken.status).toBe(409);

  await seedPublicAssets([missing]);

  const rerun = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: exported.ndjson,
    dryRun: false,
  });

  expect(rerun.status).toBe(200);
  expect((await op("list_podcasts", {})).data.value.items).toEqual([
    { slug: exported.slug, createdAt: "2026-01-01T00:00:00Z" },
  ]);
});

it("finishes a restore on re-run after it stopped between the data write and registration", async () => {
  const exported = await createPublishedShow("written-show");
  await reset();
  await seedPublicAssets(exported.publicAssets);
  const digest = await backupDigest(exported.ndjson);
  const input = { slug: exported.slug, ndjson: exported.ndjson, dryRun: false };

  await env.DIRECTORY.getByName("directory").claimRestore(
    exported.slug,
    digest,
    "2026-01-01T00:00:00Z",
    owner,
  );

  expect((await env.PODCASTS.getByName(exported.slug).restore(input, owner, digest)).ok).toBe(true);
  expect((await op("list_podcasts", {})).data.value.items).toEqual([]);

  const rerun = await op("restore_podcast", input);
  expect(rerun.status).toBe(200);
  expect(rerun.data.value.counts.episodes).toBe(2);

  const dryAgain = await op("restore_podcast", { ...input, dryRun: true });
  expect(dryAgain.data.value).toMatchObject({ dryRun: true, wouldRegenerateFeed: false });

  expect((await op("list_podcasts", {})).data.value.items).toEqual([
    { slug: exported.slug, createdAt: "2026-01-01T00:00:00Z" },
  ]);

  const after = (await op("get_podcast", { slug: exported.slug })).data.value;
  expect(after.manifest).toEqual(exported.originalPodcast.manifest);
  expect((await op("restore_podcast", input)).status).toBe(200);
});

it("refuses a re-run onto an address that holds a different show", async () => {
  const exported = await createPublishedShow("taken-show");
  await reset();
  await seedPublicAssets(exported.publicAssets);
  await op("create_podcast", { slug: exported.slug, title: "Live Show", idempotencyKey: key() });

  const refused = await op("restore_podcast", {
    slug: exported.slug,
    ndjson: exported.ndjson,
    dryRun: false,
  });

  expect(refused.status).toBe(409);
  expect(refused.data.error?.code).toBe("Conflict");
  expect((await op("get_podcast", { slug: exported.slug })).data.value.show.title).toBe(
    "Live Show",
  );
});

it("restores a backup written before show categories and copyright notices", async () => {
  const slug = "legacy-show";
  const dry = await op("restore_podcast", { slug, ndjson: legacyBackup, dryRun: true });

  expect(dry.status).toBe(200);
  expect(dry.data.value.counts).toMatchObject({ config: 1, episodes: 2, podcast_revisions: 7 });

  expect((await op("restore_podcast", { slug, ndjson: legacyBackup, dryRun: false })).status).toBe(
    200,
  );

  const revision = async (number: number) =>
    (await op("get_revision", { slug, kind: "show", id: slug, revision: number })).data.value;

  expect(await revision(1)).toMatchObject({
    categories: [{ category: "Society & Culture" }],
    copyrightNotice: { mode: "automatic", holder: "" },
  });
  expect(await revision(2)).toMatchObject({ categories: [{ category: "Comedy" }] });
  expect((await op("get_podcast", { slug })).data.value.show).toMatchObject({
    categories: [
      { category: "Comedy", subcategory: "Improv" },
      { category: "Kids & Family", subcategory: "Parenting" },
    ],
    copyrightNotice: { mode: "automatic", holder: "Ada Host" },
  });
});

it("restores the next wakeup for a scheduled release", async () => {
  const { slug, nativeEpisode, publicAssets } = await createPublishedShow("review-schedule");
  const { id, revision } = nativeEpisode;

  const saved = await op("save_episode", {
    slug,
    id,
    revision,
    episode: { title: "Scheduled correction" },
    idempotencyKey: key(),
  });

  expect(saved.status).toBe(200);

  const prepared = await op("prepare_release", {
    slug,
    episodeId: id,
    episodeRevision: saved.data.value.revision,
    expectedShow: null,
    expectedEpisode: revision,
    idempotencyKey: key(),
  });

  expect(prepared.status).toBe(200);
  const at = new Date(Date.now() + 3_600_000).toISOString();

  const scheduled = await op("schedule_release", {
    slug,
    releaseId: prepared.data.value.id,
    at,
    idempotencyKey: key(),
  });

  expect(scheduled.status).toBe(200);

  const readAlarm = () =>
    runInDurableObject(env.PODCASTS.getByName(slug), (_, state) => state.storage.getAlarm());

  expect(await readAlarm()).not.toBeNull();
  const ndjson = await exportNdjson(slug);
  await reset();
  await seedPublicAssets(publicAssets);
  expect((await op("restore_podcast", { slug, ndjson, dryRun: true })).status).toBe(200);
  expect(await readAlarm()).toBeNull();
  const restored = await op("restore_podcast", { slug, ndjson, dryRun: false });
  expect(restored.status).toBe(200);
  const listed = await op("list_releases", { slug });
  expect(listed.data.value.items.find((job) => job.id === prepared.data.value.id)?.status).toBe(
    "scheduled",
  );
  expect(await readAlarm()).toBe(Date.parse(at));
  await runInDurableObject(env.PODCASTS.getByName(slug), (_, state) => state.storage.deleteAlarm());
  expect((await op("restore_podcast", { slug, ndjson })).status).toBe(200);
  expect(await readAlarm()).toBe(Date.parse(at));
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(at) + 1000);

  try {
    await runDurableObjectAlarm(env.PODCASTS.getByName(slug));
    const releases = await op("list_releases", { slug });
    expect(releases.data.value.items.find((job) => job.id === prepared.data.value.id)?.status).toBe(
      "completed",
    );
    expect((await op("restore_podcast", { slug, ndjson })).status).toBe(200);
    const feed = await env.PUBLIC.get(`shows/${slug}/feed.xml`);
    expect(await feed?.text()).toContain("Scheduled correction");
  } finally {
    clock.mockRestore();
  }
});

it("validates chunk order, matching retries, completeness and checksum before restore", async () => {
  const slug = "legacy-show";
  const uploadId = key();
  const source = legacyBackup.trimEnd();
  const sha256 = await backupDigest(source);

  const page = (index: number, chunk: string) =>
    op("stage_restore", { slug, uploadId, page: { index, chunk } });

  const finish = (parts: number, hash = sha256) =>
    op("restore_podcast", { slug, ndjson: { uploadId, parts, sha256: hash }, dryRun: true });

  const cut = source.indexOf("\n") + 5;
  expect((await page(1, source.slice(cut))).status).toBe(409);
  expect((await page(0, source.slice(0, cut))).status).toBe(200);
  expect((await page(0, source.slice(0, cut))).data.value.received).toBe(1);
  expect((await page(0, "different")).status).toBe(409);
  expect((await finish(2)).status).toBe(409);
  const duplicate = source.slice(cut) + "\n" + source.split("\n")[1] + "\n";
  expect((await page(1, duplicate)).status).toBe(400);
  expect((await page(1, source.slice(cut))).status).toBe(200);
  expect((await finish(2, "0".repeat(64))).status).toBe(400);
  expect((await finish(2)).status).toBe(200);
  expect((await page(2, "extra")).status).toBe(409);
  expect((await op("list_podcasts", {})).data.value.items).toEqual([]);
  expect((await op("stage_restore", { slug, uploadId, page: null })).status).toBe(200);
  expect((await finish(2)).status).toBe(409);
});

it("restores more than 16 MiB of metadata with bounded requests", async () => {
  const slug = "large-backup";
  expect(
    (await op("create_podcast", { slug, title: "Large archive", idempotencyKey: key() })).status,
  ).toBe(200);
  const base = await exportNdjson(slug);
  await reset();
  const uploadId = key();
  const hash = createHash("sha256");
  let bytes = 0;
  let parts = 0;

  const append = async (chunk: string) => {
    hash.update(chunk);
    bytes += new TextEncoder().encode(chunk).length;
    const response = await op("stage_restore", { slug, uploadId, page: { index: parts, chunk } });
    expect(response.status).toBe(200);
    parts++;
  };

  await append(base);
  const document = JSON.stringify("é".repeat(60_000));

  for (let id = 0; id < 142; id++) {
    await append(
      JSON.stringify({
        table: "command_receipts",
        values: { key: `large-${id}`, fingerprint: "backup", document },
      }) + "\n",
    );
  }

  expect(bytes).toBeGreaterThan(16 * 1024 * 1024);
  const ndjson = { uploadId, parts, sha256: hash.digest("hex") };
  const dry = await op("restore_podcast", { slug, ndjson, dryRun: true });
  expect(dry.status).toBe(200);
  expect((await op("list_podcasts", {})).data.value.items).toEqual([]);
  const live = await op("restore_podcast", { slug, ndjson });
  expect(live.status).toBe(200);
  expect(live.data.value.counts).toEqual(dry.data.value.counts);
  expect(live.data.value.counts.command_receipts).toBeGreaterThanOrEqual(142);
  expect((await op("get_podcast", { slug })).data.value.show.title).toBe("Large archive");
}, 120_000);
