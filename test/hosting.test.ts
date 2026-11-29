import { publishedText } from "./published";
import { commandData } from "./operation-response";
import { env, exports } from "cloudflare:workers";
import {
  reset,
  runDurableObjectAlarm,
  runInDurableObject,
  evictDurableObject,
} from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi, assert } from "vitest";
import { publicKey } from "../src/model";
import type { Asset, Episode } from "../src/model";

let baseSlug = "first-show";

beforeEach(() => {
  baseSlug = `first-show-${crypto.randomUUID()}`;
});

const call = <T>(
  path: string,
  method = "GET",
  data?: T,
  extraHeaders: Record<string, string> = {},
) => {
  const headers = new Headers({ Origin: "http://localhost:8787", ...extraHeaders });

  if (data) {
    headers.set("Content-Type", "application/json");
  }

  return exports.default.fetch(`http://localhost:8787/api${path}`, {
    method,
    headers,
    body: data ? JSON.stringify(data) : undefined,
  });
};

afterEach(async () => {
  await reset();
});

async function media(slug: string, kind: "audio" | "image" = "audio"): Promise<Asset> {
  const key = `uploads/${slug}/${crypto.randomUUID()}.${kind === "audio" ? "mp3" : "png"}`;
  const bytes = new TextEncoder().encode(kind === "audio" ? "ID3-podcast-audio" : "image-content");
  const type = kind === "audio" ? "audio/mpeg" : "image/png";
  await env.PRIVATE.put(key, bytes, { httpMetadata: { contentType: type } });

  return { key, bytes: bytes.length, type };
}

async function show(slug = baseSlug) {
  const response = await call("/shows", "POST", { slug, title: "First & <great> show" });
  expect(response.status).toBe(201);
  const stub = env.PODCASTS.getByName(slug);
  const data = await stub.snapshot();
  await stub.saveShow(
    {
      ...data.show,
      description: "A podcast about <things> & people",
      author: "Someone",
      email: "host@example.com",
      cover: await media(slug, "image"),
    },
    data.show.revision,
  );
  const owner = { id: "test", kind: "owner" as const, source: "test", grants: [] };
  const revision = (await stub.snapshot()).show.revision;

  const prepared = await stub.command(
    "prepare_release",
    {
      slug,
      showRevision: revision,
      episodeId: null,
      episodeRevision: null,
      expectedShow: null,
      expectedEpisode: null,
      withdraw: false,
      idempotencyKey: crypto.randomUUID(),
    },
    owner,
  );

  expect(prepared.ok, JSON.stringify(prepared)).toBe(true);
  await stub.command(
    "publish_release",
    {
      slug,
      releaseId: commandData("prepare_release", prepared).value.id,
      idempotencyKey: crypto.randomUUID(),
    },
    owner,
  );
  await runDurableObjectAlarm(stub);

  return stub;
}

async function episode(slug = baseSlug, extra: Partial<Episode> = {}) {
  const saved = await env.PODCASTS.getByName(slug).saveEpisode(
    crypto.randomUUID(),
    {
      title: "An episode <script> & friends",
      description: "Plain text <script>alert(1)</script>",
      status: "published",
      audio: await media(slug),
      publishAt: new Date(Date.now() - 1000).toISOString(),
      duration: 120,
      ...extra,
    },
    0,
  );

  assert.ok(saved.audio, "Fixture episode must contain audio");

  return { ...saved, audio: saved.audio };
}

describe("authentication and API boundaries", () => {
  it("opens localhost without a login and rejects remote hosts and cross-origin writes", async () => {
    expect((await exports.default.fetch("http://localhost:8787/api/shows")).status).toBe(200);
    const session = await exports.default.fetch("http://localhost:8787/api/session");
    expect(await session.json()).toEqual({
      mode: "local",
      configured: true,
      user: { email: "Local development" },
    });
    expect(session.headers.get("Set-Cookie")).toBeNull();

    for (const host of ["studio.example.com", "localhost.example.com", "192.168.1.2"]) {
      expect((await exports.default.fetch(`https://${host}/api/shows`)).status).toBe(503);
    }

    expect(
      (
        await call(
          "/shows",
          "POST",
          { slug: "bad-origin", title: "No" },
          { Origin: "https://attacker.example" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await exports.default.fetch("http://localhost:8787/api/shows", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: '{"slug":"no-origin","title":"No"}',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await exports.default.fetch("http://localhost:8787/api/shows", {
          headers: { Origin: "https://attacker.example" },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await exports.default.fetch("http://localhost:8787/api/shows", {
          headers: { "Sec-Fetch-Site": "cross-site" },
        })
      ).status,
    ).toBe(401);
  });
  it("rejects malformed, oversized, and missing-show requests", async () => {
    expect((await call("/shows", "POST", { slug: "../../x", title: "Bad" })).status).toBe(400);
    expect(
      (await call("/shows", "POST", { slug: "huge", title: "x".repeat(140_000) })).status,
    ).toBe(413);
    expect((await call("/shows/unknown")).status).toBe(404);
  });
  it("paginates the directory without imposing a show-count limit", async () => {
    const directory = env.DIRECTORY.getByName("directory");

    for (let i = 0; i < 65; i++) {
      await directory.create(`show-${String(i).padStart(3, "0")}`);
    }

    const first = await directory.list();
    expect(first.items.length).toBe(50);
    expect(first.total).toBe(65);
    assert.ok(first.next);
    const second = await directory.list(first.next);
    expect(second.items.length).toBe(15);
    expect(second.next).toBe(null);
  });
});

describe("publishing", () => {
  it("keeps edits arriving during feed publication private", async () => {
    const stub = await show();
    const saved = await episode();
    await runDurableObjectAlarm(stub);

    const intermediate = await stub.saveEpisode(
      saved.id,
      { ...saved, title: "Intermediate" },
      saved.revision,
    );

    const actor = { id: "test", kind: "owner" as const, source: "test", grants: [] };
    const state = await stub.command("get_podcast", { slug: baseSlug }, actor);

    const prep = await stub.command(
      "prepare_release",
      {
        slug: baseSlug,
        episodeId: saved.id,
        episodeRevision: intermediate.revision,
        expectedShow: commandData("get_podcast", state).value.manifest.show,
        expectedEpisode: saved.revision,
        idempotencyKey: crypto.randomUUID(),
      },
      actor,
    );

    await stub.command(
      "publish_release",
      {
        slug: baseSlug,
        releaseId: commandData("prepare_release", prep).value.id,
        idempotencyKey: crypto.randomUUID(),
      },
      actor,
    );
    await runInDurableObject(stub, async (instance) => {
      const bucket = instance["env"].PUBLIC;
      const original = bucket.put.bind(bucket);
      let changed = false;

      const mock = vi.spyOn(bucket, "put").mockImplementation(async (...args) => {
        if (args[0].endsWith("/feed.xml") && !changed) {
          changed = true;
          await instance.saveEpisode(
            saved.id,
            { ...intermediate, title: "Latest edit" },
            intermediate.revision,
          );
        }

        return original(...args);
      });

      try {
        await instance.alarm();
      } finally {
        mock.mockRestore();
      }
    });
    const pending = (await stub.snapshot()).publication;
    expect(pending.revision).toBe(pending.publishedRevision);
    expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBe(null);
    await runDurableObjectAlarm(stub);
    const final = (await stub.snapshot()).publication;
    expect(final.revision).toBe(final.publishedRevision);
    const feed = await publishedText(`shows/${baseSlug}/feed.xml`);
    expect(feed).toContain("Intermediate");
    expect(feed).not.toContain("Latest edit");
    expect((await stub.getEpisode(saved.id)).title).toBe("Latest edit");
  });

  it("keeps drafts private and serves a static feed only after audio is available", async () => {
    const stub = await show();
    const draft = await episode(baseSlug, { status: "draft", publishAt: null });
    await runDurableObjectAlarm(stub);
    expect(await env.PUBLIC.head(publicKey(draft.audio.key))).toBe(null);
    let feed = await publishedText(`shows/${baseSlug}/feed.xml`);
    expect(feed).not.toContain("<item>");

    const published = await stub.saveEpisode(
      draft.id,
      { ...draft, status: "published", publishAt: new Date(Date.now() - 1000).toISOString() },
      draft.revision,
    );

    await runDurableObjectAlarm(stub);
    expect(await env.PUBLIC.head(publicKey(draft.audio.key))).not.toBe(null);
    expect(await env.PRIVATE.head(draft.audio.key)).not.toBe(null);
    feed = await publishedText(`shows/${baseSlug}/feed.xml`);
    const xml = feed;
    expect(xml).toContain("An episode &lt;script&gt; &amp; friends");
    expect(xml).toContain(`<guid isPermaLink="false">${published.guid}</guid>`);
    expect(xml).toContain(`length="${draft.audio.bytes}" type="audio/mpeg"`);
    expect(xml).not.toContain("<script>");
    const page = await publishedText(`shows/${baseSlug}/index.html`);
    expect(page).not.toContain("<script>");
    expect((await stub.snapshot()).publication.error).toBe(null);
    // Static delivery still works without any podcast RPC invocation.
    await evictDurableObject(stub);

    const response = await exports.default.fetch(
      `http://localhost:8787/local/shows/${baseSlug}/feed.xml`,
    );

    expect(response.status).toBe(200);
  });
  it("isolates podcasts and rejects media belonging to another show", async () => {
    const one = await show("one-show"),
      two = await show("two-show");

    const audio = await media("one-show");
    expect(
      (
        await call(`/shows/two-show/episodes/${crypto.randomUUID()}`, "PUT", {
          episode: { title: "Wrong", audio },
          revision: 0,
        })
      ).status,
    ).toBe(400);
    await episode("one-show");
    expect((await one.snapshot()).stats.total).toBe(1);
    expect((await two.snapshot()).stats.total).toBe(0);
  });
  it("preserves GUIDs and rejects stale edits and duplicate enclosures", async () => {
    const stub = await show();
    const saved = await episode();

    const changed = await stub.saveEpisode(
      saved.id,
      { ...saved, title: "Edited title" },
      saved.revision,
    );

    expect(changed.guid).toBe(saved.guid);
    expect(
      (
        await call(`/shows/${baseSlug}/episodes/${saved.id}`, "PUT", {
          episode: saved,
          revision: saved.revision,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call(`/shows/${baseSlug}/episodes/${crypto.randomUUID()}`, "PUT", {
          episode: saved,
          revision: 0,
        })
      ).status,
    ).toBe(400);
  });
  it("arms the next release, excludes future audio, and publishes it when due", async () => {
    const stub = await show();
    const release = new Date(Date.now() + 3_600_000).toISOString();
    const future = await episode(baseSlug, { status: "scheduled", publishAt: release });
    await runDurableObjectAlarm(stub);
    expect(await env.PUBLIC.head(publicKey(future.audio.key))).toBe(null);
    expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBe(
      Date.parse(release),
    );
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse(release) + 1000);

    try {
      await runDurableObjectAlarm(stub);
    } finally {
      now.mockRestore();
    }

    expect(await env.PUBLIC.head(publicKey(future.audio.key))).not.toBe(null);
    expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBe(null);
  });
  it("retains the last feed and retries after a failed publication", async () => {
    const stub = await show();
    await episode();
    await runDurableObjectAlarm(stub);
    const old = await publishedText(`shows/${baseSlug}/feed.xml`);
    const next = await episode();
    await env.PRIVATE.delete(next.audio.key);
    await runDurableObjectAlarm(stub);
    expect(await publishedText(`shows/${baseSlug}/feed.xml`)).toBe(old);
    expect((await stub.snapshot()).publication.error).toContain("retry");
    expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBeGreaterThan(
      Date.now(),
    );
    await env.PRIVATE.put(next.audio.key, "ID3-podcast-audio", {
      httpMetadata: { contentType: "audio/mpeg" },
    });
    await runDurableObjectAlarm(stub);
    expect((await stub.snapshot()).publication.error).toBe(null);
    expect(await publishedText(`shows/${baseSlug}/feed.xml`)).toContain(next.guid);
  });
  it("removes unpublished items but retains immutable enclosure files", async () => {
    const stub = await show();
    const live = await episode();
    await runDurableObjectAlarm(stub);
    await stub.saveEpisode(live.id, { ...live, status: "draft" }, live.revision);
    await runDurableObjectAlarm(stub);
    expect(await publishedText(`shows/${baseSlug}/feed.xml`)).not.toContain(live.guid);
    expect(await env.PUBLIC.head(publicKey(live.audio.key))).not.toBe(null);
  });
});

describe("media transfer", () => {
  it("completes multipart uploads idempotently and rejects a mismatched declared size", async () => {
    await show();

    const create = await call(`/shows/${baseSlug}/uploads`, "POST", {
      type: "audio/mpeg",
      bytes: 17,
    });

    expect(create.status).toBe(200);
    const upload = await create.json<{ key: string; uploadId: string }>();
    const query = new URLSearchParams(upload);

    const part = await exports.default.fetch(
      `http://localhost:8787/api/shows/${baseSlug}/uploads/part?${query.toString()}&part=1`,
      {
        method: "PUT",
        headers: { Origin: "http://localhost:8787", "Content-Length": "17" },
        body: "ID3-podcast-audio",
      },
    );

    expect(part.status).toBe(200);
    const parts = [await part.json()];

    const completed = await call(
      `/shows/${baseSlug}/uploads/complete?${query.toString()}`,
      "POST",
      parts,
    );

    expect(completed.status).toBe(200);
    expect((await completed.json<{ bytes: number }>()).bytes).toBe(17);
    expect(
      (await call(`/shows/${baseSlug}/uploads/complete?${query.toString()}`, "POST", parts)).status,
    ).toBe(200);
    expect((await exports.default.fetch(`http://localhost:8787/local/${upload.key}`)).status).toBe(
      404,
    );

    const mismatch = await (
      await call(`/shows/${baseSlug}/uploads`, "POST", { type: "audio/mpeg", bytes: 20 })
    ).json<{ key: string; uploadId: string }>();

    const mp = env.PRIVATE.resumeMultipartUpload(mismatch.key, mismatch.uploadId);
    const p = await mp.uploadPart(1, new TextEncoder().encode("short"));
    expect(
      (
        await call(
          `/shows/${baseSlug}/uploads/complete?${new URLSearchParams(mismatch).toString()}`,
          "POST",
          [p],
        )
      ).status,
    ).toBe(400);
  });
  it("supports HEAD, byte ranges, suffix ranges, ETags, and invalid-range responses", async () => {
    await env.PUBLIC.put("media/audio.mp3", "0123456789", {
      httpMetadata: { contentType: "audio/mpeg" },
    });
    const url = "http://localhost:8787/local/media/audio.mp3";
    const head = await exports.default.fetch(url, { method: "HEAD" });
    expect(head.headers.get("Content-Length")).toBe("10");
    expect(await head.text()).toBe("");
    const range = await exports.default.fetch(url, { headers: { Range: "bytes=2-5" } });
    expect(range.status).toBe(206);
    expect(range.headers.get("Content-Range")).toBe("bytes 2-5/10");
    expect(await range.text()).toBe("2345");
    expect(
      await (await exports.default.fetch(url, { headers: { Range: "bytes=-3" } })).text(),
    ).toBe("789");
    expect((await exports.default.fetch(url, { headers: { Range: "bytes=20-30" } })).status).toBe(
      416,
    );
    const etag = head.headers.get("ETag");
    assert.ok(etag);
    expect(
      (
        await exports.default.fetch(url, {
          headers: { "If-None-Match": etag },
        })
      ).status,
    ).toBe(304);
  });
});
