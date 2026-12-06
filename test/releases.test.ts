import assert from "node:assert/strict";
import { Deferred, Effect, Fiber, Schema } from "effect";
import { releaseStore } from "@podstead/worker/storage/release-store";
import { transitionRelease } from "@podstead/core";
import { ReleaseService } from "../src/release-service";
import { ErrorCode } from "@podstead/contracts";
import { env, exports } from "cloudflare:workers";
import { reset, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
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

function signal() {
  const deferred = Effect.runSync(Deferred.make<void>());

  return {
    promise: Effect.runPromise(Deferred.await(deferred)),
    resolve: () => Effect.runSync(Deferred.succeed(deferred, undefined)),
  };
}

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
  const pending = (await op("get_episode", { slug, id })).data.value;
  expect(pending.pending.map((job) => job.id)).toEqual([release.id]);
  expect(pending.released).toBeNull();
  await runDurableObjectAlarm(env.PODCASTS.getByName(slug));
  const published = await env.PUBLIC.get(`shows/${slug}/feed.xml`);
  assert(published);
  const feed = await published.text();
  expect(feed).toContain("Original episode");
  expect(feed).not.toContain("PRIVATE");
  expect(feed).toContain("podcast:chapters");
  const completed = (await op("get_release", { slug, releaseId: release.id })).data.value;
  expect(completed.status).toBe("completed");
  expect(completed.feedUrl).toBe(
    `${env.PUBLIC_BASE_URL.replace(/\/$/, "")}/shows/${slug}/feed.xml`,
  );
  expect((await op("get_episode", { slug, id })).data.value.working.title).toBe("PRIVATE EPISODE");
  expect((await op("get_episode", { slug, id })).data.value.released?.title).toBe(
    "Original episode",
  );
  expect((await op("get_episode", { slug, id })).data.value.pending).toEqual([]);
  const podcast = (await op("get_podcast", { slug })).data.value;
  expect(podcast.show.title).toBe("PRIVATE SHOW");
  expect(podcast.releasedShow?.title).toBe("Original show");
  expect(podcast.releases).toEqual([]);
  expect(podcast.feedUrl).toBe(completed.feedUrl);
  expect((await op("get_revision", { slug, kind: "episode", id, revision })).data.value).toEqual(
    episode,
  );
  expect((await op("validate", { slug, id, revision })).data.value.valid).toBe(true);
  expect(
    (await op("get_revision", { slug, kind: "episode", id, revision: 999 })).data.error?.code,
  ).toBe("NotFound");
  expect((await op("validate", { slug, id, revision: 999 })).data.error?.code).toBe("NotFound");
});

it("names an out-of-date show revision and media from another show", async () => {
  const { slug, episode } = await setup();

  const stale = await op("prepare_release", {
    slug,
    showRevision: 1,
    episodeId: episode.id,
    episodeRevision: episode.revision,
    expectedShow: null,
    expectedEpisode: null,
    idempotencyKey: key(),
  });

  expect(stale.data.error?.code).toBe("Precondition");
  expect(stale.data.error?.message).toMatch(
    /^Show revision 1 is out of date; the current draft is revision 2\. .*Add a show description\./,
  );

  await op("create_podcast", { slug: "other-show", title: "Other", idempotencyKey: key() });

  const borrowed = await op("save_episode", {
    slug: "other-show",
    id: key(),
    revision: 0,
    episode: { title: "Borrowed", audio: episode.audio },
    idempotencyKey: key(),
  });

  expect(borrowed.data.error?.message).toBe(
    `This audio belongs to another show (${slug}). Upload it to other-show and use the new asset.`,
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
          at: new Date(Date.now() + 3_600_000).toISOString(),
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

  const at = new Date(Date.now() + 3_600_000).toISOString();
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
  assert(content.audio);
  const otherAudio = { ...content.audio, key: `uploads/${slug}/${key()}.mp3` };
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

  const published = await env.PUBLIC.get(`shows/${slug}/feed.xml`);
  assert(published);
  const feed = await published.text();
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

      if (args[0].endsWith("feed.xml")) {
        throw new Error("lost acknowledgement");
      }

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
  const published = await env.PUBLIC.get(`shows/${slug}/feed.xml`);
  assert(published);
  const feed = await published.text();
  assert(episode.audio);
  expect(await env.PUBLIC.head(episode.audio.key.replace("uploads/", "media/"))).not.toBeNull();
  await runDurableObjectAlarm(stub);
  expect(await (await env.PUBLIC.get(`shows/${slug}/feed.xml`))?.text()).toBe(feed);
  expect((await op("get_release", { slug, releaseId: release.id })).data.value).toMatchObject({
    status: "completed",
    attempts: 2,
  });
});

type LateWrite = { write?: Promise<R2Object> };

const fastR2 = { lookupMs: 100, writeMs: 100, chunkMs: 100, commitMs: 100 };

function withBody(object: R2ObjectBody, body: ReadableStream<Uint8Array>) {
  return Object.defineProperty(object, "body", { value: body });
}

function trickle(bytes: Uint8Array, delayMs: number) {
  let offset = 0;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      await new Promise((resolve) => {
        setTimeout(resolve, delayMs);
      });

      if (offset >= bytes.length) {
        controller.close();

        return;
      }

      controller.enqueue(bytes.slice(offset, offset + 1));
      offset++;
    },
  });
}

it("times out a stalled private media read and completes the same generation on the next alarm", async () => {
  const { slug, release } = await setup();
  const stub = env.PODCASTS.getByName(slug);
  await op("publish_release", { slug, releaseId: release.id, idempotencyKey: key() });

  const retryAt = await runInDurableObject(stub, async (instance, state) => {
    const bucket = instance["env"].PRIVATE;
    const get = bucket.get.bind(bucket);

    const stall = vi.spyOn(bucket, "get").mockImplementation(async (...args) => {
      const object = await get(...args);

      return object && withBody(object, new ReadableStream({ pull: () => new Promise(() => {}) }));
    });

    try {
      await Effect.runPromise(new ReleaseService(state.storage, instance["env"], fastR2).alarm());
    } finally {
      stall.mockRestore();
    }

    return state.storage.getAlarm();
  });

  assert(retryAt);
  const failed = (await op("get_release", { slug, releaseId: release.id })).data.value;
  expect(failed).toMatchObject({ status: "publishing", attempts: 1 });
  expect(failed.error).toMatch(
    /^Attempt 1 failed: Reading private artwork \S+ did not respond within 100 ms\./,
  );
  expect(failed.error).toContain(
    `tries again automatically at ${new Date(retryAt).toISOString().slice(0, 19).replace("T", " ")} UTC`,
  );
  expect(await env.PUBLIC.head(`shows/${slug}/feed.xml`)).toBeNull();
  await runDurableObjectAlarm(stub);

  expect((await op("get_release", { slug, releaseId: release.id })).data.value).toMatchObject({
    status: "completed",
    attempts: 2,
    error: null,
  });
});

it("keeps copying media that is slow but still making progress", async () => {
  const { slug, release, episode } = await setup();
  const stub = env.PODCASTS.getByName(slug);
  await op("publish_release", { slug, releaseId: release.id, idempotencyKey: key() });
  await runInDurableObject(stub, async (instance, state) => {
    const bucket = instance["env"].PRIVATE;
    const get = bucket.get.bind(bucket);

    const slow = vi.spyOn(bucket, "get").mockImplementation(async (...args) => {
      const object = await get(...args);

      return object && withBody(object, trickle(new Uint8Array(await object.arrayBuffer()), 60));
    });

    try {
      await Effect.runPromise(new ReleaseService(state.storage, instance["env"], fastR2).alarm());
    } finally {
      slow.mockRestore();
    }
  });

  expect((await op("get_release", { slug, releaseId: release.id })).data.value).toMatchObject({
    status: "completed",
    attempts: 1,
  });
  assert(episode.audio);
  const media = await env.PUBLIC.get(episode.audio.key.replace("uploads/", "media/"));
  expect(await media?.text()).toBe("ID3xx");
});

it("ignores a timed-out feed write that lands after a newer generation", async () => {
  const { slug, show, release } = await setup();
  const stub = env.PODCASTS.getByName(slug);
  await op("publish_release", { slug, releaseId: release.id, idempotencyKey: key() });
  const late = signal();
  const stale: LateWrite = {};

  await runInDurableObject(stub, async (instance, state) => {
    const bucket = instance["env"].PUBLIC;
    const put = bucket.put.bind(bucket);

    const hang = vi.spyOn(bucket, "put").mockImplementation((...args) => {
      if (!args[0].endsWith("feed.xml")) {
        return put(...args);
      }

      stale.write = late.promise.then(() => put(...args));

      return stale.write;
    });

    try {
      await Effect.runPromise(new ReleaseService(state.storage, instance["env"], fastR2).alarm());
    } finally {
      hang.mockRestore();
    }
  });

  expect((await op("get_release", { slug, releaseId: release.id })).data.value.error).toContain(
    "Writing public shows/release-show/feed.xml did not respond within 100 ms.",
  );
  await runDurableObjectAlarm(stub);

  expect((await op("get_release", { slug, releaseId: release.id })).data.value).toMatchObject({
    status: "completed",
    attempts: 2,
  });

  const newer = (
    await op("save_podcast", {
      slug,
      revision: show.revision,
      idempotencyKey: key(),
      show: { ...show, title: "Newer show", slug: undefined, revision: undefined },
    })
  ).data.value;

  const next = (
    await op("prepare_release", {
      slug,
      showRevision: newer.revision,
      expectedShow: show.revision,
      expectedEpisode: null,
      idempotencyKey: key(),
    })
  ).data.value;

  await op("publish_release", { slug, releaseId: next.id, idempotencyKey: key() });
  await runDurableObjectAlarm(stub);

  expect((await op("get_release", { slug, releaseId: next.id })).data.value.status).toBe(
    "completed",
  );

  late.resolve();
  expect(await stale.write).toBeNull();
  expect(await (await env.PUBLIC.get(`shows/${slug}/feed.xml`))?.text()).toContain("Newer show");
});

it("retries accepted work without changing its authority, and authorizes receipt replays", async () => {
  const { slug, release } = await setup();
  const stub = env.PODCASTS.getByName(slug);
  const reader = (await op("create_grant", { shows: [slug], idempotencyKey: key() })).data.value;

  const publisher = (
    await op("create_grant", {
      shows: [slug],
      capabilities: ["podcasts:read", "releases:publish"],
      idempotencyKey: key(),
    })
  ).data.value;

  const input = { slug, releaseId: release.id, idempotencyKey: key() };
  expect((await op("retry_release", input, reader.token)).status).toBe(403);
  const accepted = (await op("publish_release", { ...input, idempotencyKey: key() })).data.value;
  const retried = await op("retry_release", input, publisher.token);
  expect(retried.status).toBe(200);
  expect(retried.data.value).toEqual(accepted);
  expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).not.toBeNull();
  expect(
    (await op("retry_release", { ...input, releaseId: key() }, publisher.token)).data.error?.code,
  ).toBe("Conflict");

  await runDurableObjectAlarm(stub);
  expect((await op("get_release", { slug, releaseId: release.id })).data.value.status).toBe(
    "completed",
  );
  expect((await op("retry_release", input, publisher.token)).data.value).toEqual(accepted);
  expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBeNull();
  expect(
    (await op("retry_release", { ...input, idempotencyKey: key() }, publisher.token)).data.value
      .status,
  ).toBe("completed");
  expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBeNull();
  await op("revoke_grant", { id: publisher.grant.id, idempotencyKey: key() });
  expect((await op("retry_release", input, publisher.token)).status).toBe(401);
});

it("does not activate prepared or cancelled releases when retrying", async () => {
  const { slug, release } = await setup();
  const stub = env.PODCASTS.getByName(slug);
  const input = { slug, releaseId: release.id, idempotencyKey: key() };
  expect((await op("retry_release", input)).data.value.status).toBe("prepared");
  expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBeNull();
  await op("publish_release", { ...input, idempotencyKey: key() });
  await op("cancel_release", { ...input, idempotencyKey: key() });
  await runDurableObjectAlarm(stub);
  expect((await op("retry_release", { ...input, idempotencyKey: key() })).data.value.status).toBe(
    "cancelled",
  );
  expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBeNull();
  expect(
    (await op("retry_release", { ...input, releaseId: key(), idempotencyKey: key() })).status,
  ).toBe(404);
  expect(await env.PUBLIC.head(`shows/${slug}/feed.xml`)).toBeNull();
});

it("pages release history without omitting or repeating jobs", async () => {
  const { slug, show, episode, release } = await setup();
  const ids = [release.id];

  for (let i = 0; i < 51; i++) {
    const next = await op("prepare_release", {
      slug,
      showRevision: show.revision,
      episodeId: episode.id,
      episodeRevision: episode.revision,
      expectedShow: null,
      expectedEpisode: null,
      idempotencyKey: key(),
    });

    expect(next.status).toBe(200);
    ids.push(next.data.value.id);
  }

  const first = (await op("list_releases", { slug })).data.value;
  expect(first.items).toHaveLength(50);
  assert(first.next);
  const last = (await op("list_releases", { slug, after: first.next })).data.value;
  expect(last.items).toHaveLength(2);
  expect(last.next).toBeNull();
  expect([...first.items, ...last.items].map((job) => job.id)).toEqual(ids.sort());
  expect((await op("get_release", { slug, releaseId: key() })).data.error?.code).toBe("NotFound");
});

it("rejects malformed persisted release states at the operation boundary", async () => {
  const { slug, release } = await setup();
  await runInDurableObject(env.PODCASTS.getByName(slug), (_, state) => {
    state.storage.sql.exec(
      "UPDATE releases SET document=json_set(document,'$.status','publishing') WHERE id=?",
      release.id,
    );
  });

  const result = await op("get_release", { slug, releaseId: release.id });
  expect(result.status).toBe(503);
  expect(result.data.error?.code).toBe("Storage");
  expect(await env.PUBLIC.head(`shows/${slug}/feed.xml`)).toBeNull();
});

it("preserves acceptance's durable wake while an idle publisher tries to sleep", async () => {
  const { slug, release } = await setup();
  const stub = env.PODCASTS.getByName(slug);
  await runInDurableObject(stub, async (instance, state) => {
    const armed = signal();
    const resume = signal();
    const setAlarm = state.storage.setAlarm.bind(state.storage);
    let pauseAcceptance = true;

    const alarm = vi.spyOn(state.storage, "setAlarm").mockImplementation(async (...args) => {
      await setAlarm(...args);

      if (pauseAcceptance) {
        pauseAcceptance = false;
        armed.resolve();
        await resume.promise;
      }
    });

    const acceptance = op("publish_release", {
      slug,
      releaseId: release.id,
      idempotencyKey: key(),
    });

    try {
      await armed.promise;
      await instance.alarm();
      expect(await state.storage.getAlarm()).not.toBeNull();
    } finally {
      resume.resolve();
      expect((await acceptance).status).toBe(200);
      alarm.mockRestore();
    }
  });
  await runDurableObjectAlarm(stub);
  expect((await op("get_release", { slug, releaseId: release.id })).data.value.status).toBe(
    "completed",
  );
});

it("coalesces overlapping publisher runs while a public feed write is in flight", async () => {
  const { slug, release } = await setup();
  const stub = env.PODCASTS.getByName(slug);
  await op("publish_release", { slug, releaseId: release.id, idempotencyKey: key() });
  await runInDurableObject(stub, async (instance) => {
    const writing = signal();
    const resume = signal();
    const bucket = instance["env"].PUBLIC;
    const put = bucket.put.bind(bucket);
    let feedWrites = 0;

    const fault = vi.spyOn(bucket, "put").mockImplementation(async (...args) => {
      if (args[0].endsWith("feed.xml")) {
        feedWrites++;
        writing.resolve();
        await resume.promise;
      }

      return put(...args);
    });

    const first = instance.alarm();

    try {
      await writing.promise;
      const second = instance.alarm();
      resume.resolve();
      await Promise.all([first, second]);
      expect(feedWrites).toBe(1);
    } finally {
      resume.resolve();
      await first;
      fault.mockRestore();
    }
  });
  expect((await op("get_release", { slug, releaseId: release.id })).data.value).toMatchObject({
    status: "completed",
    attempts: 1,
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
  assert(content.audio);
  const audio = { ...content.audio, key: `uploads/${slug}/${key()}.mp3` };
  await env.PRIVATE.put(audio.key, "ID3xx", { httpMetadata: { contentType: audio.type } });

  const changed = await op("save_episode", {
    slug,
    id,
    revision,
    episode: { audio },
    idempotencyKey: key(),
  });

  expect(changed.data.value.markers).toEqual([]);
  const replacement = { ...content.audio, key: `uploads/${slug}/${key()}.mp3` };
  await env.PRIVATE.put(replacement.key, "ID3xx", { httpMetadata: { contentType: audio.type } });

  const withExplicitMarkers = await op("save_episode", {
    slug,
    id,
    revision: changed.data.value.revision,
    episode: {
      audio: replacement,
      markers: [{ id: "updated", title: "New chapter", offset: 1 }],
    },
    idempotencyKey: key(),
  });

  expect(withExplicitMarkers.status).toBe(200);
  expect(withExplicitMarkers.data.value.markers).toEqual([
    { id: "updated", title: "New chapter", offset: 1, url: null },
  ]);

  const audioCleared = await op("save_episode", {
    slug,
    id,
    revision: withExplicitMarkers.data.value.revision,
    episode: { audio: null },
    carryMarkers: true,
    idempotencyKey: key(),
  });

  expect(audioCleared.status).toBe(200);
  expect(audioCleared.data.value.markers).toEqual([]);
  expect(
    (await op("save_episode", { slug, id, revision, episode: content, idempotencyKey: key() })).data
      .error?.code,
  ).toBe("Conflict");
});

it("returns the current revision when a save repeats the working content", async () => {
  const { slug, show, episode } = await setup();
  const { id, guid, revision, createdAt, ...content } = episode;
  const showInput = { slug, revision: show.revision, show: { title: show.title } };
  const episodeInput = { slug, id, revision, episode: content };
  const repeatShow = { ...showInput, idempotencyKey: key() };
  const repeatEpisode = { ...episodeInput, idempotencyKey: key() };

  expect((await op("save_podcast", repeatShow)).data.value).toEqual(show);
  expect((await op("save_podcast", repeatShow)).data.value).toEqual(show);
  expect((await op("save_episode", repeatEpisode)).data.value).toEqual(episode);
  expect((await op("save_episode", repeatEpisode)).data.value).toEqual(episode);
  expect(
    (await op("save_podcast", { ...repeatShow, show: { title: "Renamed" } })).data.error?.code,
  ).toBe("Conflict");

  const renamed = await op("save_podcast", {
    ...showInput,
    show: { title: "Renamed" },
    idempotencyKey: key(),
  });

  const retitled = await op("save_episode", {
    ...episodeInput,
    episode: { title: "Retitled" },
    idempotencyKey: key(),
  });

  expect(renamed.data.value.revision).toBe(show.revision + 1);
  expect(retitled.data.value.revision).toBe(episode.revision + 1);
});

it("allows clearing migrationSourceUrl via ShowPatch while keeping podcastGuid locked", async () => {
  const { slug, show } = await setup();
  const guid = crypto.randomUUID();

  const setFields = await op("save_podcast", {
    slug,
    revision: show.revision,
    show: {
      migrationSourceUrl: "https://old.example.com/feed.xml",
      podcastGuid: guid,
    },
    idempotencyKey: key(),
  });

  expect(setFields.status).toBe(200);
  expect(setFields.data.value.migrationSourceUrl).toBe("https://old.example.com/feed.xml");
  expect(setFields.data.value.podcastGuid).toBe(guid);

  const cleared = await op("save_podcast", {
    slug,
    revision: setFields.data.value.revision,
    show: { migrationSourceUrl: null },
    idempotencyKey: key(),
  });

  expect(cleared.status).toBe(200);
  expect(cleared.data.value.migrationSourceUrl).toBeUndefined();
  expect(cleared.data.value.podcastGuid).toBe(guid);

  const clearGuid = await exports.default.fetch("http://localhost:8787/api/v1/save_podcast", {
    method: "POST",
    headers: { Origin: "http://localhost:8787", "Content-Type": "application/json" },
    body: JSON.stringify({
      slug,
      revision: cleared.data.value.revision,
      show: { podcastGuid: null },
      idempotencyKey: key(),
    }),
  });

  expect(clearGuid.status).toBe(400);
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

it("validates transcript uploads, then promotes and links them on release", async () => {
  const { slug, episode, release } = await setup();
  await op("publish_release", { slug, releaseId: release.id, idempotencyKey: key() });
  await runDurableObjectAlarm(env.PODCASTS.getByName(slug));

  const uploadText = async (text: string, type = "application/x-subrip") => {
    const body = new TextEncoder().encode(text);

    const transfer = (
      await op("prepare_upload", { slug, type, bytes: body.length, idempotencyKey: key() })
    ).data.value;

    const part = await exports.default.fetch(`${transfer.partUrl}&part=1`, {
      method: "PUT",
      body,
      headers: { "Content-Length": String(body.length) },
    });

    const complete = await exports.default.fetch(transfer.completeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify([await part.json()]),
    });

    return { transfer, complete };
  };

  const broken = await uploadText("1\n00:00:01,000 -> 00:00:02,000\nMissing arrow\n");
  expect(broken.complete.status).toBe(400);
  expect(await env.PRIVATE.head(broken.transfer.key)).toBeNull();

  const good = await uploadText(
    "\uFEFF1\r\n00:00:01,110 --> 00:00:04,740\r\nHello\r\n\r\n2\r\n00:00:04,800 --> 00:00:09,150\r\nThere\r\n",
  );

  expect(good.complete.status).toBe(200);
  expect(good.transfer.key).toMatch(/\.srt$/);
  const { key: fileKey, bytes } = good.transfer;
  const { id, guid, revision, createdAt, ...content } = episode;

  const attached = (
    await op("save_episode", {
      slug,
      id,
      revision,
      idempotencyKey: key(),
      episode: {
        transcripts: [
          { file: { key: fileKey, bytes, type: "application/x-subrip" }, captions: true },
        ],
      },
    })
  ).data.value;

  expect(attached).toMatchObject({ guid, createdAt, title: content.title });

  const correction = (
    await op("prepare_release", {
      slug,
      episodeId: id,
      episodeRevision: attached.revision,
      expectedShow: release.showRevision,
      expectedEpisode: revision,
      idempotencyKey: key(),
    })
  ).data.value;

  await op("publish_release", { slug, releaseId: correction.id, idempotencyKey: key() });
  await runDurableObjectAlarm(env.PODCASTS.getByName(slug));
  const publicKey = fileKey.replace(/^uploads\//, "media/");
  const promoted = await env.PUBLIC.head(publicKey);
  expect(promoted?.httpMetadata?.contentType).toBe("application/x-subrip");
  const feed = await (await env.PUBLIC.get(`shows/${slug}/feed.xml`))?.text();

  expect(feed).toContain(
    `<podcast:transcript url="${env.PUBLIC_BASE_URL.replace(/\/$/, "")}/${publicKey}" type="application/x-subrip" rel="captions"/>`,
  );
});

it("bounds transfer parts to the declared file without discarding valid progress", async () => {
  const { slug } = await setup();
  const input = { slug, type: "audio/mpeg", bytes: 8, idempotencyKey: key() };
  const transfer = (await op("prepare_upload", input)).data.value;

  const part = (number: number, contents: string) =>
    exports.default.fetch(`${transfer.partUrl}&part=${number}`, {
      method: "PUT",
      headers: { "Content-Length": String(contents.length) },
      body: contents,
    });

  const unexpectedCreation = await exports.default.fetch(transfer.abortUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "audio/mpeg", bytes: 8 }),
  });

  expect(unexpectedCreation.status).toBe(405);
  expect(unexpectedCreation.headers.get("Allow")).toBe("DELETE");
  expect((await part(2, "ID3audio")).status).toBe(400);
  expect((await part(1, "ID3audiox")).status).toBe(400);
  expect((await part(1, "ID3")).status).toBe(400);
  expect((await op("prepare_upload", input)).data.value.parts).toEqual([]);
  expect((await part(1, "ID3audio")).status).toBe(200);
  expect((await part(1, "ID3audio")).status).toBe(200);
  const resumed = (await op("prepare_upload", input)).data.value;
  expect(resumed.parts).toHaveLength(1);

  const complete = (parts: typeof resumed.parts) =>
    exports.default.fetch(resumed.completeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parts),
    });

  expect((await complete([...resumed.parts, { partNumber: 2, etag: "unexpected" }])).status).toBe(
    400,
  );
  const unchanged = (await op("prepare_upload", input)).data.value;
  expect(unchanged.state).toBe("uploading");
  expect(unchanged.parts).toEqual(resumed.parts);
  expect((await complete(resumed.parts)).status).toBe(200);
  expect((await complete(resumed.parts)).status).toBe(200);
  expect((await op("prepare_upload", input)).data.value.state).toBe("completed");
  expect(await env.PRIVATE.head(transfer.key)).toMatchObject({ size: 8 });
  expect((await exports.default.fetch(transfer.completeUrl)).status).toBe(405);
});

it("marks size-rejected completed uploads aborted so resume never returns dead multipart receipts", async () => {
  const { slug } = await setup();
  const input = { slug, type: "audio/mpeg", bytes: 8, idempotencyKey: key() };
  const transfer = (await op("prepare_upload", input)).data.value;
  const multipart = env.PRIVATE.resumeMultipartUpload(transfer.key, transfer.uploadId);
  const part = await multipart.uploadPart(1, new TextEncoder().encode("ID3xx"));

  const response = await exports.default.fetch(transfer.completeUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify([part]),
  });

  expect(response.status).toBe(400);
  expect(await env.PRIVATE.head(transfer.key)).toBeNull();
  const resumed = (await op("prepare_upload", input)).data.value;
  expect(resumed.state).toBe("aborted");
  expect((await exports.default.fetch(transfer.completeUrl, { method: "POST" })).status).toBe(409);
  const fresh = (await op("prepare_upload", { ...input, idempotencyKey: key() })).data.value;
  expect(fresh.state).toBe("uploading");
  expect(fresh.uploadId).not.toBe(transfer.uploadId);
});

it("preserves a completed R2 object across malformed completion and expired access", async () => {
  const { slug } = await setup();
  const input = { slug, type: "audio/mpeg", bytes: 8, idempotencyKey: key() };
  const transfer = (await op("prepare_upload", input)).data.value;
  const multipart = env.PRIVATE.resumeMultipartUpload(transfer.key, transfer.uploadId);
  const part = await multipart.uploadPart(1, new TextEncoder().encode("ID3audio"));
  await multipart.complete([part]);

  const complete = (parts: Array<R2UploadedPart>) =>
    exports.default.fetch(transfer.completeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parts),
    });

  expect((await complete([part, part])).status).toBe(400);
  expect((await op("prepare_upload", input)).data.value.state).toBe("uploading");
  expect(await env.PRIVATE.head(transfer.key)).toMatchObject({ size: 8 });
  const expired = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_001);

  try {
    expect((await complete([part])).status).toBe(401);
    expect(await env.PRIVATE.head(transfer.key)).toMatchObject({ size: 8 });

    const renewed = await op("get_upload", {
      slug,
      key: transfer.key,
      uploadId: transfer.uploadId,
    });

    expect(renewed.status).toBe(200);
    expect((await complete([part])).status).toBe(200);
    expect((await complete([part])).status).toBe(200);
    expect((await op("prepare_upload", input)).data.value.state).toBe("completed");
  } finally {
    expired.mockRestore();
  }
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
  for (let i = 0; i < 52; i++) {
    await op("create_podcast", {
      slug: `hidden-${String(i).padStart(3, "0")}`,
      title: "Hidden",
      idempotencyKey: key(),
    });
  }

  await op("create_podcast", { slug: "visible-show", title: "Visible", idempotencyKey: key() });
  const expiresAt = new Date(Date.now() + 60_000).toISOString();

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
  const releaseId = key();

  const refused = await op(
    "publish_release",
    { slug, releaseId, idempotencyKey: key() },
    grant.token,
  );

  expect(refused.status).toBe(403);
  expect(refused.data.error?.code).toBe("Forbidden");
  expect(refused.data.error?.message).toContain("update_access");
  expect(refused.data.error?.message).not.toMatch(/https?:\/\//);

  const permissions = (await op("capabilities", {}, grant.token)).data.value.publishing;
  expect(permissions?.mode).toBe("agent");
  expect(permissions?.shows).toEqual([
    expect.objectContaining({ slug, publish: false, schedule: false, cancel: false }),
  ]);
  expect(permissions?.shows[0]?.explanation).toContain("update_access");
  await op("revoke_grant", { id: grant.grant.id, idempotencyKey: key() });
  expect((await op("get_podcast", { slug }, grant.token)).status).toBe(401);
});

it("lets an agent publish shows it creates when its own grant already allows publishing", async () => {
  const grant = (
    await op("create_grant", {
      shows: [],
      capabilities: ["podcasts:create", "releases:publish"],
      idempotencyKey: key(),
    })
  ).data.value;

  const slug = "published-by-agent";
  expect(
    (
      await op(
        "create_podcast",
        { slug, title: "Agent published", idempotencyKey: key() },
        grant.token,
      )
    ).status,
  ).toBe(200);

  const permissions = await op("capabilities", { slug }, grant.token);

  const available = (name: string) =>
    permissions.data.value.operations.find((o: { name: string }) => o.name === name)?.available;

  expect(available("publish_release")).toBe(true);
  expect(available("schedule_release")).toBe(false);
  expect(permissions.data.value.publishing?.shows).toEqual([
    expect.objectContaining({ slug, publish: true, schedule: false }),
  ]);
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

it("keeps release history paginated and pending work independent of terminal history", async () => {
  const { slug, release } = await setup();
  await runInDurableObject(env.PODCASTS.getByName(slug), (instance, state) => {
    const store = releaseStore(state.storage);
    const proposal = store.tx.release(release.id);
    assert(proposal);
    const now = new Date().toISOString();

    const queued = transitionRelease(proposal, {
      type: "publish",
      actor: "owner",
      authority: ["owner"],
      acceptedAt: now,
    });

    const terminal = transitionRelease(proposal, { type: "cancel" });
    state.storage.sql.exec("DROP INDEX releases_pending;");

    for (let i = 0; i < 120; i++) {
      store.tx.saveRelease({
        ...terminal,
        id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      });
    }

    store.tx.saveRelease(queued);
    const service = new ReleaseService(state.storage, instance["env"]);
    const queries = vi.spyOn(state.storage.sql, "exec");

    try {
      expect(service.pending().map((r) => r.id)).toEqual([release.id]);
      const first = service.list("");
      assert(first.next);
      const second = service.list(first.next);
      assert(second.next);
      const third = service.list(second.next);
      const records = [...first.items, ...second.items, ...third.items];
      expect(records).toHaveLength(121);
      expect(new Set(records.map((r) => r.id)).size).toBe(121);
      expect(third.next).toBeNull();

      for (const result of queries.mock.results) {
        assert(result.type === "return");
        expect(result.value.rowsRead).toBeLessThanOrEqual(51);
      }
    } finally {
      queries.mockRestore();
    }

    store.tx.saveRelease(terminal);
    expect(service.pending()).toEqual([]);
    expect(new ReleaseService(state.storage, instance["env"]).pending()).toEqual([]);

    const publishing = transitionRelease(queued, {
      type: "activate",
      manifest: store.tx.manifest(),
      now: Date.parse(now),
    });

    store.tx.saveRelease(transitionRelease(publishing, { type: "publication-completed", at: now }));
    store.tx.saveRelease(
      transitionRelease(
        {
          ...queued,
          id: "00000000-0000-4000-8000-000000000000",
          acceptedAt: "2020-01-01T00:00:00.000Z",
        },
        { type: "cancel" },
      ),
    );
    assert(proposal.episodeId);
    expect(service.pending()).toEqual([]);
  });
});

it("limits revision reads to the frozen feed while preserving the full released archive", async () => {
  const { slug, show, episode, release } = await setup();
  const stub = env.PODCASTS.getByName(slug);
  const publishedAt = new Date().toISOString();

  const ids = Array.from(
    { length: 25 },
    (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  );

  await runInDurableObject(stub, async (instance, state) => {
    const sql = state.storage.sql;
    const limitedShow = JSON.stringify({ ...show, feedLimit: 10 });
    sql.exec("UPDATE config SET document=? WHERE id=1", limitedShow);
    sql.exec(
      "UPDATE podcast_revisions SET document=? WHERE kind='show' AND revision=?",
      limitedShow,
      show.revision,
    );

    for (const id of ids) {
      sql.exec(
        "INSERT INTO podcast_revisions VALUES ('episode', ?, 1, ?)",
        id,
        JSON.stringify({ ...episode, id, guid: `urn:uuid:${id}`, revision: 1, title: id }),
      );
    }

    const store = releaseStore(state.storage);
    store.tx.saveManifest({
      generation: 1,
      show: show.revision,
      episodes: Object.fromEntries(ids.map((id) => [id, { revision: 1, publishedAt }])),
    });
    const proposal = store.tx.release(release.id);
    assert(proposal);

    const queued = transitionRelease(proposal, {
      type: "publish",
      actor: "owner",
      authority: ["owner"],
      acceptedAt: publishedAt,
    });

    store.tx.saveRelease(
      transitionRelease(queued, {
        type: "activate",
        manifest: store.tx.manifest(),
        now: Date.parse(publishedAt),
      }),
    );
    const reads = vi.spyOn(sql, "exec");

    try {
      await instance.alarm();
      expect(
        reads.mock.calls.filter(([query]) =>
          query.startsWith("SELECT document FROM podcast_revisions"),
        ).length,
      ).toBeLessThanOrEqual(11);
    } finally {
      reads.mockRestore();
    }

    expect(Object.keys(store.tx.manifest().episodes)).toHaveLength(26);
    expect(store.tx.revision("episode", ids[0], 1)?.title).toBe(ids[0]);
  });
  const published = await env.PUBLIC.get(`shows/${slug}/feed.xml`);
  assert(published);
  const feed = await published.text();
  const expected = [episode.id, ...ids].sort((a, b) => b.localeCompare(a)).slice(0, 10);
  expect(feed.split("<item>")).toHaveLength(11);
  let previous = -1;

  for (const id of expected) {
    const position = feed.indexOf(id);
    expect(position).toBeGreaterThan(previous);
    previous = position;
  }

  expect(feed).not.toContain(ids[0]);
});

it("shares queue and manifest reads within a page while preserving episode state across requests", async () => {
  const { slug, episode, release } = await setup();

  await runInDurableObject(env.PODCASTS.getByName(slug), (instance, state) => {
    const sql = state.storage.sql;
    const store = releaseStore(state.storage);
    const proposal = store.tx.release(release.id);
    assert(proposal);

    const ids = Array.from(
      { length: 60 },
      (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    );

    const now = "2026-11-28T12:00:00.000Z";

    for (const id of ids) {
      sql.exec(
        "INSERT INTO episodes VALUES (?, ?, NULL)",
        id,
        JSON.stringify({ ...episode, id, guid: `urn:uuid:${id}`, audio: null }),
      );
    }

    store.tx.saveManifest({
      generation: 1,
      show: 1,
      episodes: { [ids[0]]: { revision: 1, publishedAt: now } },
    });

    const scheduled = transitionRelease(
      { ...proposal, id: ids[2], episodeId: ids[2], showRevision: null },
      {
        type: "schedule",
        at: "2030-01-01T00:00:00.000Z",
        acceptedAt: now,
        actor: "owner",
        authority: ["owner"],
      },
    );

    store.tx.saveRelease(scheduled);

    const queued = transitionRelease(
      { ...proposal, id: ids[3], episodeId: ids[3] },
      {
        type: "publish",
        acceptedAt: now,
        actor: "owner",
        authority: ["owner"],
      },
    );

    const publishing = transitionRelease(queued, {
      type: "activate",
      manifest: store.tx.manifest(),
      now: Date.parse(now),
    });

    store.tx.saveRelease(
      transitionRelease(publishing, {
        type: "publication-failed",
        message: "Publication interrupted",
      }),
    );
    store.tx.saveRelease({ ...queued, id: ids[4], episodeId: ids[2] });

    const expected = ids.slice(0, 50).map((id) => store.tx.episode(id));
    const queries = vi.spyOn(sql, "exec");

    try {
      const first = instance.snapshot();
      expect(first.episodes).toEqual(expected);
      expect(first.next).toBe(ids[49]);
      expect(first.stats).toEqual({ total: 61, live: 1, scheduled: 1 });
      expect(first.publication.error).toBe("Publication interrupted");
      expect(
        queries.mock.calls.filter(([query]) =>
          query.startsWith("SELECT document FROM releases WHERE json_extract(document,'$.status')"),
        ),
      ).toHaveLength(1);
      expect(
        queries.mock.calls.filter(
          ([query]) => query === "SELECT document FROM released_manifest WHERE id=1",
        ),
      ).toHaveLength(1);
      const second = instance.snapshot(first.next ?? "");
      expect(second.episodes.map((e) => e.id)).toEqual([...ids.slice(50), episode.id]);
      expect(second.next).toBeNull();
      expect(instance.snapshot(episode.id).episodes).toEqual([]);
    } finally {
      queries.mockRestore();
    }

    store.tx.saveRelease(transitionRelease(scheduled, { type: "cancel" }));
    store.tx.saveRelease(
      transitionRelease({ ...queued, id: ids[4], episodeId: ids[2] }, { type: "cancel" }),
    );
    store.tx.saveRelease(transitionRelease(publishing, { type: "retry-publication" }));
    const refreshed = instance.snapshot();
    expect(refreshed.episodes.find((e) => e.id === ids[2])?.id).toBe(ids[2]);
    expect(refreshed.stats.scheduled).toBe(0);
    expect(refreshed.publication.error).toBeNull();
  });
});

it("keeps publisher ownership until an interrupted storage write settles", async () => {
  const { slug, release } = await setup();
  const stub = env.PODCASTS.getByName(slug);
  await op("publish_release", { slug, releaseId: release.id, idempotencyKey: key() });
  await runInDurableObject(stub, async (instance, state) => {
    const service = new ReleaseService(state.storage, instance["env"]);
    const writing = signal();
    const resume = signal();
    const bucket = instance["env"].PUBLIC;
    const put = bucket.put.bind(bucket);
    let writes = 0;

    const fault = vi.spyOn(bucket, "put").mockImplementation(async (...args) => {
      if (args[0].endsWith("feed.xml")) {
        writes++;
        writing.resolve();
        await resume.promise;
      }

      return put(...args);
    });

    const first = Effect.runFork(service.alarm());

    try {
      await writing.promise;
      const interrupted = Effect.runPromise(Fiber.interrupt(first));
      const second = Effect.runFork(service.alarm());
      await Effect.runPromise(Effect.yieldNow);
      expect(writes).toBe(1);
      expect(service["publisher"].kind).toBe("running");
      resume.resolve();
      await interrupted;
      await Effect.runPromise(Fiber.await(second));
      expect(service["publisher"].kind).toBe("idle");
      const retryAt = await state.storage.getAlarm();
      assert(retryAt !== null);
      const clock = vi.spyOn(Date, "now").mockReturnValue(retryAt);

      try {
        await Effect.runPromise(service.alarm());
      } finally {
        clock.mockRestore();
      }

      const outcome = service.get(release.id);
      expect(outcome.status, outcome.error ?? undefined).toBe("completed");
      expect(writes).toBe(2);
    } finally {
      resume.resolve();
      await Effect.runPromise(Fiber.interrupt(first));
      fault.mockRestore();
    }
  });
});

it("lets an agent give itself every show and permission in agent mode", async () => {
  await op("create_podcast", { slug: "first-show", title: "First", idempotencyKey: key() });
  await op("create_podcast", { slug: "other-show", title: "Other", idempotencyKey: key() });

  const grant = (
    await op("create_grant", {
      shows: ["first-show"],
      capabilities: ["podcasts:read"],
      idempotencyKey: key(),
    })
  ).data.value;

  expect((await op("get_podcast", { slug: "other-show" }, grant.token)).status).toBe(403);

  const updated = await op(
    "update_access",
    {
      allShows: true,
      capabilities: ["podcasts:read", "drafts:write", "releases:publish"],
      idempotencyKey: key(),
    },
    grant.token,
  );

  expect(updated.status).toBe(200);
  expect(updated.data.value.mode).toBe("agent");
  expect(updated.data.value.grant.allShows).toBe(true);
  expect((await op("get_podcast", { slug: "other-show" }, grant.token)).status).toBe(200);

  const listed = (await op("list_podcasts", {}, grant.token)).data.value;
  expect(listed.items.map((item: { slug: string }) => item.slug)).toEqual(
    expect.arrayContaining(["first-show", "other-show"]),
  );

  const everyShow = (await op("capabilities", {}, grant.token)).data.value.publishing?.shows;
  expect(everyShow?.map((show) => show.slug)).toEqual(
    expect.arrayContaining(["first-show", "other-show"]),
  );

  const permissions = (await op("capabilities", { slug: "other-show" }, grant.token)).data.value;
  expect(permissions.publishing?.shows[0]?.publish).toBe(true);

  const minting = await op(
    "update_access",
    { capabilities: ["podcasts:read", "grants:manage"], idempotencyKey: key() },
    grant.token,
  );

  expect(minting.status).toBe(403);
  expect(minting.data.error?.message).toContain("podstead grant create");
});

it("keeps release permissions with a person in review mode", async () => {
  await op("create_podcast", { slug: "reviewed-show", title: "Reviewed", idempotencyKey: key() });
  expect(
    (await op("set_agent_mode", { mode: "review", idempotencyKey: key() })).data.value.mode,
  ).toBe("review");

  const grant = (
    await op("create_grant", {
      shows: ["reviewed-show"],
      capabilities: ["podcasts:read"],
      idempotencyKey: key(),
    })
  ).data.value;

  const refused = await op(
    "update_access",
    { capabilities: ["podcasts:read", "releases:publish"], idempotencyKey: key() },
    grant.token,
  );

  expect(refused.status).toBe(403);
  expect(refused.data.error?.message).toContain("podstead access mode agent");

  const drafts = await op(
    "update_access",
    { capabilities: ["podcasts:read", "drafts:write"], idempotencyKey: key() },
    grant.token,
  );

  expect(drafts.status).toBe(200);
  expect(drafts.data.value.mode).toBe("review");

  const publish = await op(
    "publish_release",
    { slug: "reviewed-show", releaseId: key(), idempotencyKey: key() },
    grant.token,
  );

  expect(publish.data.error?.message).toContain("review mode");
  expect(publish.data.error?.message).toContain("podstead release publish --show reviewed-show");
  expect(
    (await op("set_agent_mode", { mode: "agent", idempotencyKey: key() }, grant.token)).status,
  ).toBe(403);
});
