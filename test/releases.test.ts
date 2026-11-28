import { Schema } from "effect";
import { ErrorCode } from "@r2cast/contracts";
import { env, exports } from "cloudflare:workers";
import { reset, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import type { Operation } from "@r2cast/contracts";
import { operationData } from "./operation-response";

afterEach(reset);

const op = async <K extends Operation, T>(name: K, input: T, token?: string) => {
  const headers = new Headers({
    "Content-Type": "application/json",
    Origin: "http://localhost:8787",
  });

  if (token) headers.set("Authorization", `Bearer ${token}`);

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

async function setup(slug = "release-show") {
  await op("create_podcast", { slug, title: "Original show", idempotencyKey: key() });
  const cover = { key: `uploads/${slug}/${key()}.png`, type: "image/png", bytes: 5 };
  const audio = { key: `uploads/${slug}/${key()}.mp3`, type: "audio/mpeg", bytes: 5 };
  await env.PRIVATE.put(cover.key, "image", { httpMetadata: { contentType: cover.type } });
  await env.PRIVATE.put(audio.key, "ID3xx", { httpMetadata: { contentType: audio.type } });

  const show = (
    await op("save_podcast", {
      slug,
      revision: 1,
      idempotencyKey: key(),
      show: {
        title: "Original show",
        description: "Description",
        author: "Owner",
        email: "owner@example.com",
        cover,
        publicPages: true,
      },
    })
  ).data.value;

  const episode = (
    await op("save_episode", {
      slug,
      id: key(),
      revision: 0,
      idempotencyKey: key(),
      episode: {
        title: "Original episode",
        audio,
        duration: 10,
        markers: [{ id: "start", offset: 0, title: "Opening" }],
      },
    })
  ).data.value;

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

  return { slug, show, episode, release };
}

it("publishes frozen revisions; later show/episode edits and markers stay private", async () => {
  const { slug, show, episode, release } = await setup();

  const accepted = await op("publish_release", {
    slug,
    releaseId: release.id,
    idempotencyKey: key(),
  });

  expect(accepted.status).toBe(200);
  await op("save_podcast", {
    slug,
    revision: show.revision,
    idempotencyKey: key(),
    show: { ...show, title: "PRIVATE SHOW", slug: undefined, revision: undefined },
  });
  const { id, guid, revision, createdAt, ...content } = episode;

  const edited = await op("save_episode", {
    slug,
    id,
    revision,
    idempotencyKey: key(),
    episode: { ...content, title: "PRIVATE EPISODE", markers: [] },
  });

  expect(edited.status).toBe(200);
  await runDurableObjectAlarm(env.PODCASTS.getByName(slug));
  const feed = await (await env.PUBLIC.get(`shows/${slug}/feed.xml`))!.text();
  expect(feed).toContain("Original episode");
  expect(feed).not.toContain("PRIVATE");
  expect(feed).toContain("podcast:chapters");
  expect((await op("get_release", { slug, releaseId: release.id })).data.value.status).toBe(
    "completed",
  );
  expect((await op("get_episode", { slug, id })).data.value.working.title).toBe("PRIVATE EPISODE");
  expect((await op("get_episode", { slug, id })).data.value.released.title).toBe(
    "Original episode",
  );
});

it("denies default agents, allows scoped grants, and rejects revoked credentials and mismatched replays", async () => {
  const { slug, release, episode } = await setup();
  const grant = (await op("create_grant", { shows: [slug], idempotencyKey: key() })).data.value;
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
    (
      await op(
        "schedule_release",
        {
          slug,
          releaseId: release.id,
          at: new Date(Date.now() + 3600000).toISOString(),
          idempotencyKey: key(),
        },
        grant.token,
      )
    ).status,
  ).toBe(403);
  expect(await env.PUBLIC.head(`shows/${slug}/feed.xml`)).toBeNull();
  expect((await op("get_podcast", { slug: "another-show" }, grant.token)).status).toBe(403);

  const authorized = (
    await op("create_grant", {
      shows: [slug],
      capabilities: ["podcasts:read", "releases:publish"],
      idempotencyKey: key(),
    })
  ).data.value;

  const input = { slug, releaseId: release.id, idempotencyKey: key() };
  expect((await op("publish_release", input, authorized.token)).status).toBe(200);
  expect((await op("publish_release", input, authorized.token)).data.value.id).toBe(release.id);
  await op("revoke_grant", { id: authorized.grant.id, idempotencyKey: key() });
  expect((await op("publish_release", input, authorized.token)).status).toBe(401);
  await runDurableObjectAlarm(env.PODCASTS.getByName(slug));
  expect((await op("get_episode", { slug, id: episode.id })).data.value.released).not.toBeNull();

  const mutation = {
    slug,
    id: key(),
    revision: 0,
    episode: { title: "one" },
    idempotencyKey: key(),
  };

  expect((await op("save_episode", mutation)).status).toBe(200);
  expect(
    (await op("save_episode", { ...mutation, episode: { title: "two" } })).data.error?.code,
  ).toBe("Conflict");
});

it("pins scheduled content, preserves unrelated jobs, and cancels before activation", async () => {
  const { slug, episode, release } = await setup();
  const stub = env.PODCASTS.getByName(slug);
  await op("publish_release", { slug, releaseId: release.id, idempotencyKey: key() });
  await runDurableObjectAlarm(stub);
  const { id, guid, createdAt, revision, ...content } = episode;

  const second = (
    await op("save_episode", {
      slug,
      id,
      revision,
      episode: { ...content, title: "Scheduled revision" },
      idempotencyKey: key(),
    })
  ).data.value;

  const prep = (
    await op("prepare_release", {
      slug,
      episodeId: id,
      episodeRevision: second.revision,
      expectedShow: null,
      expectedEpisode: revision,
      idempotencyKey: key(),
    })
  ).data.value;

  const at = new Date(Date.now() + 3600000).toISOString();
  const schedule = { slug, releaseId: prep.id, at, idempotencyKey: key() };
  expect((await op("schedule_release", schedule)).status).toBe(200);
  expect((await op("schedule_release", schedule)).data.value.id).toBe(prep.id);
  await op("save_episode", {
    slug,
    id,
    revision: second.revision,
    episode: { ...content, title: "Private revision after scheduling" },
    idempotencyKey: key(),
  });
  const otherAudio = { ...content.audio!, key: `uploads/${slug}/${key()}.mp3` };
  await env.PRIVATE.put(otherAudio.key, "ID3xx", {
    httpMetadata: { contentType: otherAudio.type },
  });

  const other = (
    await op("save_episode", {
      slug,
      id: key(),
      revision: 0,
      episode: { ...content, title: "Cancelled episode", audio: otherAudio },
      idempotencyKey: key(),
    })
  ).data.value;

  const cancelled = (
    await op("prepare_release", {
      slug,
      episodeId: other.id,
      episodeRevision: other.revision,
      expectedShow: null,
      expectedEpisode: null,
      idempotencyKey: key(),
    })
  ).data.value;

  await op("schedule_release", { slug, releaseId: cancelled.id, at, idempotencyKey: key() });
  expect(
    (await op("cancel_release", { slug, releaseId: cancelled.id, idempotencyKey: key() })).data
      .value.status,
  ).toBe("cancelled");
  await runDurableObjectAlarm(stub);
  expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBe(
    Date.parse(at),
  );
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse(at) + 1000);

  try {
    await runDurableObjectAlarm(stub);
  } finally {
    now.mockRestore();
  }

  const feed = await (await env.PUBLIC.get(`shows/${slug}/feed.xml`))!.text();
  expect(feed).toContain("Scheduled revision");
  expect(feed).not.toContain("Private revision");
  expect(feed).not.toContain("Cancelled episode");
  expect((await op("get_episode", { slug, id })).data.value.working.title).toContain(
    "Private revision",
  );
  expect(
    (await op("cancel_release", { slug, releaseId: prep.id, idempotencyKey: key() })).data.value
      .status,
  ).toBe("completed");
});

it("retries a frozen generation after the feed write succeeded but its acknowledgement was lost", async () => {
  const { slug, release, episode } = await setup();
  const stub = env.PODCASTS.getByName(slug);
  await op("publish_release", { slug, releaseId: release.id, idempotencyKey: key() });
  await runInDurableObject(stub, async (instance) => {
    const bucket = instance["env"].PUBLIC;
    const put = bucket.put.bind(bucket);

    const fault = vi.spyOn(bucket, "put").mockImplementation(async (...args) => {
      const value = await put(...args);

      if (args[0].endsWith("feed.xml")) throw new Error("lost acknowledgement");

      return value;
    });

    try {
      await instance.alarm();
    } finally {
      fault.mockRestore();
    }
  });
  expect((await op("get_release", { slug, releaseId: release.id })).data.value).toMatchObject({
    status: "publishing",
    attempts: 1,
  });
  const feed = await (await env.PUBLIC.get(`shows/${slug}/feed.xml`))!.text();
  expect(await env.PUBLIC.head(episode.audio!.key.replace("uploads/", "media/"))).not.toBeNull();
  await runDurableObjectAlarm(stub);
  expect(await (await env.PUBLIC.get(`shows/${slug}/feed.xml`))!.text()).toBe(feed);
  expect((await op("get_release", { slug, releaseId: release.id })).data.value).toMatchObject({
    status: "completed",
    attempts: 2,
  });
});

it("validates markers, clears them on replacement, and rejects stale edits", async () => {
  const { slug, episode } = await setup();
  const { id, guid, revision, createdAt, ...content } = episode;

  const mutation = {
    slug,
    id,
    revision,
    episode: { ...content, markers: [{ id: "bad", title: "Outside", offset: 10 }] },
    idempotencyKey: key(),
  };

  expect((await op("save_episode", mutation)).data.error?.code).toBe("Validation");
  expect(
    (
      await op("save_episode", {
        ...mutation,
        episode: {
          ...content,
          markers: [
            { id: "same", title: "A", offset: 0 },
            { id: "same", title: "B", offset: 2 },
          ],
        },
      })
    ).status,
  ).toBe(400);
  const audio = { ...content.audio!, key: `uploads/${slug}/${key()}.mp3` };
  await env.PRIVATE.put(audio.key, "ID3xx", { httpMetadata: { contentType: audio.type } });

  const changed = await op("save_episode", {
    slug,
    id,
    revision,
    episode: { ...content, audio },
    idempotencyKey: key(),
  });

  expect(changed.data.value.markers).toEqual([]);
  expect(
    (await op("save_episode", { slug, id, revision, episode: content, idempotencyKey: key() })).data
      .error?.code,
  ).toBe("Conflict");
});

it("resumes and aborts uploads, renews access, supports private ranges and revokes previews", async () => {
  const { slug } = await setup();
  const grant = (await op("create_grant", { shows: [slug], idempotencyKey: key() })).data.value;
  const input = { slug, type: "audio/mpeg", bytes: 8, idempotencyKey: key() };
  const first = (await op("prepare_upload", input, grant.token)).data.value;

  const part = await exports.default.fetch(`${first.partUrl}&part=1`, {
    method: "PUT",
    body: "ID3audio",
    headers: { "Content-Length": "8" },
  });

  expect(part.status).toBe(200);
  const recovered = (await op("prepare_upload", input, grant.token)).data.value;
  expect(recovered.uploadId).toBe(first.uploadId);
  expect(recovered.parts).toHaveLength(1);

  const complete = () =>
    exports.default.fetch(recovered.completeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(recovered.parts),
    });

  expect((await complete()).status).toBe(200);
  expect((await complete()).status).toBe(200);
  expect((await op("prepare_upload", { ...input, bytes: 9 }, grant.token)).data.error?.code).toBe(
    "Conflict",
  );
  const preview = (await op("preview_asset", { slug, key: first.key }, grant.token)).data.value;
  const range = await exports.default.fetch(preview.url, { headers: { Range: "bytes=0-2" } });
  expect(range.status).toBe(206);
  expect(await range.text()).toBe("ID3");
  expect((await exports.default.fetch(preview.url.replace(/token=.*/, "token=wrong"))).status).toBe(
    401,
  );
  const expired = vi.spyOn(Date, "now").mockReturnValue(Date.parse(preview.expiresAt) + 1);

  try {
    expect((await exports.default.fetch(preview.url)).status).toBe(401);
  } finally {
    expired.mockRestore();
  }

  const abandoned = (await op("prepare_upload", { ...input, idempotencyKey: key() }, grant.token))
    .data.value;

  expect((await exports.default.fetch(abandoned.abortUrl, { method: "DELETE" })).status).toBe(200);

  const rejectedPart = await exports.default.fetch(`${abandoned.partUrl}&part=1`, {
    method: "PUT",
    body: "ID3audio",
    headers: { "Content-Length": "8" },
  });

  expect(rejectedPart.status).toBe(409);
  expect(await rejectedPart.json()).toMatchObject({ error: { code: "Conflict" } });
  expect(await env.PRIVATE.head(abandoned.key)).toBeNull();
  await op("revoke_grant", { id: grant.grant.id, idempotencyKey: key() });
  expect((await exports.default.fetch(preview.url)).status).toBe(403);
  expect((await complete()).status).toBe(403);
});

it("returns original creation receipts and never exposes them to unauthorized callers", async () => {
  const input = { slug: "created-once", title: "Initial", idempotencyKey: key() };
  const first = await op("create_podcast", input);
  expect(first.status).toBe(200);
  expect((await op("create_podcast", input)).data).toEqual(first.data);
  expect((await op("create_podcast", { ...input, title: "Different" })).data.error?.code).toBe(
    "Conflict",
  );
  expect((await op("create_podcast", { ...input, idempotencyKey: key() })).status).toBe(409);

  const grant = (await op("create_grant", { shows: [input.slug], idempotencyKey: key() })).data
    .value;

  expect((await op("create_podcast", input, grant.token)).status).toBe(403);
});

it("exports immutable history consistently and rejects a changed export", async () => {
  const { slug, episode } = await setup();
  const page = await op("export_metadata", { slug });
  expect(page.status).toBe(200);
  const records = page.data.value.records;
  expect(records.some((r) => r.table === "podcast_revisions")).toBe(true);
  expect(JSON.stringify(records)).not.toContain("accessToken");
  expect((await op("export_metadata", { slug, version: page.data.value.version })).status).toBe(
    200,
  );
  await op("save_episode", {
    slug,
    id: episode.id,
    revision: episode.revision,
    episode: { title: "Changed" },
    idempotencyKey: key(),
  });
  expect(
    (await op("export_metadata", { slug, version: page.data.value.version })).data.error?.code,
  ).toBe("Conflict");
});

it("does not leak inaccessible show names through pagination and denies expired grants", async () => {
  const directory = env.DIRECTORY.getByName("directory");

  for (let i = 0; i < 52; i++) await directory.create(`hidden-${String(i).padStart(3, "0")}`);
  await directory.create("visible-show");
  const expiresAt = new Date(Date.now() + 60000).toISOString();

  const grant = (
    await op("create_grant", { shows: ["visible-show"], expiresAt, idempotencyKey: key() })
  ).data.value;

  const listed = await op("list_podcasts", {}, grant.token);
  expect(listed.data.value.items.map((i) => i.slug)).toEqual(["visible-show"]);
  expect(listed.data.value.next).toBeNull();
  expect(JSON.stringify(listed)).not.toContain("hidden");
  const time = vi.spyOn(Date, "now").mockReturnValue(Date.parse(expiresAt) + 1);

  try {
    expect((await op("list_podcasts", {}, grant.token)).status).toBe(401);
  } finally {
    time.mockRestore();
  }
});

it("grants private access to newly created shows without expanding publishing scopes", async () => {
  const grant = (
    await op("create_grant", {
      shows: [],
      capabilities: ["podcasts:create"],
      idempotencyKey: key(),
    })
  ).data.value;

  const slug = "created-by-agent";
  expect(
    (
      await op(
        "create_podcast",
        { slug, title: "Agent owned draft", idempotencyKey: key() },
        grant.token,
      )
    ).status,
  ).toBe(200);
  expect((await op("get_podcast", { slug }, grant.token)).status).toBe(200);
  expect(
    (
      await op(
        "save_episode",
        { slug, id: key(), revision: 0, episode: { title: "Private" }, idempotencyKey: key() },
        grant.token,
      )
    ).status,
  ).toBe(200);
  expect(
    (await op("publish_release", { slug, releaseId: key(), idempotencyKey: key() }, grant.token))
      .status,
  ).toBe(403);
  await op("revoke_grant", { id: grant.grant.id, idempotencyKey: key() });
  expect((await op("get_podcast", { slug }, grant.token)).status).toBe(401);
});

it("keeps the documented legacy draft credential usable on canonical transfers and previews", async () => {
  const { slug } = await setup();

  const session = (
    await op(
      "prepare_upload",
      { slug, type: "audio/mpeg", bytes: 8, idempotencyKey: key() },
      env.MCP_TOKEN,
    )
  ).data.value;

  const part = await exports.default.fetch(`${session.partUrl}&part=1`, {
    method: "PUT",
    body: "ID3audio",
    headers: { "Content-Length": "8" },
  });

  expect(part.status).toBe(200);

  const complete = await exports.default.fetch(session.completeUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify([await part.json()]),
  });

  expect(complete.status).toBe(200);
  const preview = (await op("preview_asset", { slug, key: session.key }, env.MCP_TOKEN)).data.value;
  expect((await exports.default.fetch(preview.url)).status).toBe(200);
});

it("cannot attach media in the gap between multipart completion and validation", async () => {
  const { slug } = await setup();

  const session = (
    await op("prepare_upload", { slug, type: "audio/mpeg", bytes: 8, idempotencyKey: key() })
  ).data.value;

  const multipart = env.PRIVATE.resumeMultipartUpload(session.key, session.uploadId);
  const part = await multipart.uploadPart(1, new TextEncoder().encode("notaudio"));
  await multipart.complete([part]);

  const saved = await op("save_episode", {
    slug,
    id: key(),
    revision: 0,
    episode: { title: "Unvalidated", audio: { key: session.key, bytes: 8, type: "audio/mpeg" } },
    idempotencyKey: key(),
  });

  expect(saved.data.error?.code).toBe("Precondition");

  const completed = await exports.default.fetch(session.completeUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify([part]),
  });

  expect(completed.status).toBe(400);
  expect(
    Schema.decodeUnknownSync(Schema.Struct({ error: Schema.Struct({ code: ErrorCode }) }))(
      await completed.json(),
    ).error.code,
  ).toBe("Validation");
  expect(await env.PRIVATE.head(session.key)).toBeNull();
});
