import { assert } from "vitest";
import { Effect, Schema } from "effect";
import { outputs } from "../packages/contracts/src/index";
import { env, exports } from "cloudflare:workers";
import {
  reset,
  runDurableObjectAlarm,
  runInDurableObject,
  evictDurableObject,
} from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import {
  checkDistribution,
  checkPodcastIndex,
  publicFeedAddress,
  submitToPodcastIndex,
  validListingUrl,
} from "../src/distribution";
import { publicKey } from "../src/model";
import type { Asset } from "../src/model";
import { createHash } from "node:crypto";

const agent = "test-agent-key-not-for-production-0987654321";

const call = <T>(path: string, method = "GET", data?: T, token = "") => {
  const headers = new Headers({
    Origin: "http://localhost:8787",
    "Content-Type": "application/json",
  });

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  return exports.default.fetch(`http://localhost:8787/api/shows/distribution-show${path}`, {
    method,
    headers,
    body: data ? JSON.stringify(data) : undefined,
  });
};

afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

async function fixture(published = true) {
  await env.DIRECTORY.getByName("directory").create("distribution-show");
  const stub = env.PODCASTS.getByName("distribution-show");
  await stub.initialize("distribution-show", "Distribution show");

  const cover: Asset = {
    key: `uploads/distribution-show/${crypto.randomUUID()}.png`,
    bytes: 5,
    type: "image/png",
  };

  const audio: Asset = {
    key: `uploads/distribution-show/${crypto.randomUUID()}.mp3`,
    bytes: 8,
    type: "audio/mpeg",
  };

  await env.PRIVATE.put(cover.key, "cover", { httpMetadata: { contentType: cover.type } });
  await env.PRIVATE.put(audio.key, "ID3audio", { httpMetadata: { contentType: audio.type } });
  await stub.saveShow(
    {
      title: "Distribution show",
      description: "Ready for listeners",
      author: "Owner",
      email: "host@example.com",
      cover,
    },
    1,
  );

  const episode = await stub.saveEpisode(
    crypto.randomUUID(),
    {
      title: "A published episode",
      audio,
      status: published ? "published" : "draft",
      publishAt: published ? new Date(Date.now() - 1000).toISOString() : null,
    },
    0,
  );

  await runDurableObjectAlarm(stub);

  return { stub, cover, audio, episode };
}

const integrationEnv = () => ({
  ...env,
  PODCAST_INDEX_KEY: "test-index-key",
  PODCAST_INDEX_SECRET: "test-index-secret",
});

it("reports localhost and drafts as blockers and constructs Apple's prefilled submission URL", async () => {
  await fixture(false);
  const response = await call("/distribution");
  expect(response.status).toBe(200);
  const data = Schema.decodeUnknownSync(outputs.get_distribution)(await response.json());
  expect(data.ready).toBe(false);
  expect(data.checks.flatMap((c) => (!c.passed ? [c.id] : []))).toContain("address");
  expect(data.checks.find((c) => c.id === "episode")?.passed).toBe(false);
  const apple = data.providers.find((p) => p.id === "apple");
  assert.ok(apple);
  expect(new URL(apple.submitUrl).searchParams.get("submitfeed")).toBe(data.feedUrl);
  expect(data.providers.find((p) => p.id === "podcast_index")?.mode).toBe("setup_required");
  expect((await call("/distribution", "GET", undefined, agent)).status).toBe(401);
});

it("checks publication state and the real stored media, including missing enclosures", async () => {
  const { stub, audio, episode } = await fixture();
  await runInDurableObject(stub, (instance) => {
    const replacement = { ...integrationEnv(), PUBLIC_BASE_URL: "https://media.example.com" };
    Object.defineProperty(instance["releases"], "env", {
      value: replacement,
      configurable: true,
    });
    Object.defineProperty(instance, "env", {
      value: { ...env, PUBLIC_BASE_URL: "https://media.example.com" },
      configurable: true,
    });
  });
  await stub.republish();
  await runDurableObjectAlarm(stub);
  const snapshot = await stub.snapshot();

  const report = () =>
    Effect.runPromise(
      checkDistribution(
        { ...env, PUBLIC_BASE_URL: "https://media.example.com" },
        snapshot.show,
        snapshot.publication,
        episode,
      ),
    );

  expect((await report()).ready).toBe(true);
  await env.PUBLIC.delete(publicKey(audio.key));
  expect((await report()).checks.find((c) => c.id === "audio")?.passed).toBe(false);

  const future = {
    ...episode,
    status: "scheduled" as const,
    publishAt: new Date(Date.now() + 60_000).toISOString(),
  };

  const stale = await Effect.runPromise(
    checkDistribution(env, snapshot.show, snapshot.publication, future),
  );

  expect(stale.checks.find((c) => c.id === "current")?.passed).toBe(false);
});

it("persists owner records across eviction without queuing publication and prevents lost updates", async () => {
  const { stub } = await fixture();
  const before = await stub.snapshot();

  const record = {
    status: "listed",
    listingUrl: "https://podcasts.apple.com/us/podcast/my-show/id1234",
    notes: "Claimed the existing listing",
  };

  const response = await call("/distribution/apple", "PUT", { record, revision: 0 });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    ...record,
    source: "owner",
    revision: 1,
    checkedAt: null,
  });
  expect((await call("/distribution/apple", "PUT", { record, revision: 0 })).status).toBe(409);
  await evictDurableObject(stub);
  expect((await stub.snapshot()).distribution.find((r) => r.provider === "apple")).toMatchObject(
    record,
  );
  expect((await stub.snapshot()).publication).toEqual(before.publication);
  expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBe(null);
});

it("rejects unsafe or wrong-directory URLs, forged API verification and unsupported automation", async () => {
  await fixture();

  for (const listingUrl of [
    "javascript:alert(1)",
    "https://open.spotify.com.evil.example/show/123",
    "https://user:password@open.spotify.com/show/123",
    "https://open.spotify.com/episode/123",
    "",
  ]) {
    expect(
      (
        await call("/distribution/spotify", "PUT", {
          record: { status: "listed", listingUrl },
          revision: 0,
        })
      ).status,
    ).toBe(400);
  }

  expect(
    (
      await call("/distribution/spotify", "PUT", {
        record: { status: "submitted", source: "api" },
        revision: 0,
      })
    ).status,
  ).toBe(400);
  expect((await call("/distribution/apple/submit", "POST", { revision: 0 })).status).toBe(400);
  expect((await call("/distribution/podcast_index/submit", "POST", { revision: 0 })).status).toBe(
    400,
  );
  expect(
    (
      await call(
        "/distribution/spotify",
        "PUT",
        { record: { status: "submitted" }, revision: 0 },
        agent,
      )
    ).status,
  ).toBe(401);
  expect(validListingUrl("amazon", "https://music.amazon.co.uk/podcasts/123/show")).toBe(true);

  for (const url of [
    "http://media.example.com/feed.xml",
    "https://127.0.0.1/feed.xml",
    "https://[::1]/feed.xml",
    "https://local.localhost/feed.xml",
    "https://user:pass@media.example.com/feed.xml",
  ]) {
    expect(publicFeedAddress(url)).toBe(false);
  }
});

it("signs the real Podcast Index protocol, handles receipts separately from listing confirmation", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ status: "true", feedId: 123, existed: "false" }))
    .mockResolvedValueOnce(
      Response.json({ status: true, feed: { id: 123, url: "https://media.example.com/feed.xml" } }),
    );

  const feedUrl = "https://media.example.com/feed.xml";
  expect(await Effect.runPromise(submitToPodcastIndex(integrationEnv(), feedUrl))).toEqual({
    status: "submitted",
    listingUrl: "https://podcastindex.org/podcast/123",
  });
  const [url, options] = fetch.mock.calls[0];
  const target = new URL(new Request(url).url);
  expect(target.searchParams.get("url")).toBe(feedUrl);
  expect(target.pathname).toBe("/api/1.0/add/byfeedurl");
  expect(options?.method).toBe("POST");
  expect(options?.redirect).toBe("error");
  const headers = new Headers(options?.headers);
  expect(headers.get("Authorization")).toBe(
    createHash("sha1")
      .update("test-index-keytest-index-secret" + headers.get("X-Auth-Date"))
      .digest("hex"),
  );
  expect(await Effect.runPromise(checkPodcastIndex(integrationEnv(), feedUrl))).toMatchObject({
    status: "listed",
  });
});

it("never treats rejection, mismatched feeds or invalid provider responses as success", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  fetch.mockResolvedValueOnce(
    Response.json({ status: "false", description: "raw-private-provider-error" }),
  );
  await expect(
    Effect.runPromise(submitToPodcastIndex(integrationEnv(), "https://media.example.com/feed.xml")),
  ).rejects.toThrow("did not confirm");
  fetch.mockResolvedValueOnce(new Response("sensitive-error", { status: 403 }));
  await expect(
    Effect.runPromise(submitToPodcastIndex(integrationEnv(), "https://media.example.com/feed.xml")),
  ).rejects.toThrow("write permission");
  fetch.mockResolvedValueOnce(
    Response.json({ status: true, feed: { id: 1, url: "https://another.example.com/feed.xml" } }),
  );
  await expect(
    Effect.runPromise(checkPodcastIndex(integrationEnv(), "https://media.example.com/feed.xml")),
  ).rejects.toThrow("different feed");
  fetch.mockResolvedValueOnce(new Response("x".repeat(256 * 1024 + 1)));
  await expect(
    Effect.runPromise(submitToPodcastIndex(integrationEnv(), "https://media.example.com/feed.xml")),
  ).rejects.toThrow("oversized");
});

it("records automatic submissions durably and makes repeated submissions harmless", async () => {
  const { stub } = await fixture();
  await runInDurableObject(stub, (instance) => {
    const replacement = { ...integrationEnv(), PUBLIC_BASE_URL: "https://media.example.com" };
    Object.defineProperty(instance["releases"], "env", {
      value: replacement,
      configurable: true,
    });
    Object.defineProperty(instance, "env", {
      value: { ...integrationEnv(), PUBLIC_BASE_URL: "https://media.example.com" },
      configurable: true,
    });
  });
  await stub.republish();
  await runDurableObjectAlarm(stub);

  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ status: true, feedId: 123, existed: false }));

  const submitted = await stub.runDistributionAction("podcast_index", "submit", 0);
  expect(submitted).toMatchObject({ status: "submitted", source: "api", pendingUntil: null });
  expect(await stub.runDistributionAction("podcast_index", "submit", submitted.revision)).toEqual(
    submitted,
  );
  expect(fetch).toHaveBeenCalledTimes(1);
  fetch.mockImplementationOnce(async () =>
    Response.json({ status: true, feed: { id: 123, url: submitted.feedUrl } }),
  );
  const checked = await stub.runDistributionAction("podcast_index", "check", submitted.revision);
  expect(checked).toMatchObject({ status: "listed", source: "api", lastError: null });
  expect(checked.checkedAt).toBeTruthy();
  await evictDurableObject(stub);
  expect(
    (await stub.snapshot()).distribution.find((r) => r.provider === "podcast_index")?.status,
  ).toBe("listed");
});

it("retains actionable failure state and does not overwrite owner changes made during a provider request", async () => {
  const { stub } = await fixture();
  await runInDurableObject(stub, (instance) => {
    const replacement = { ...integrationEnv(), PUBLIC_BASE_URL: "https://media.example.com" };
    Object.defineProperty(instance["releases"], "env", {
      value: replacement,
      configurable: true,
    });
    Object.defineProperty(instance, "env", {
      value: { ...integrationEnv(), PUBLIC_BASE_URL: "https://media.example.com" },
      configurable: true,
    });
  });
  await stub.republish();
  await runDurableObjectAlarm(stub);

  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new Error("network-down-secret"));

  const failed = await stub.runDistributionAction("podcast_index", "submit", 0);
  expect(failed.status).toBe("needs_attention");
  expect(failed.lastError).toContain("did not confirm");
  expect(JSON.stringify(failed)).not.toContain("network-down-secret");

  const result = await runInDurableObject(stub, async (instance) => {
    fetch.mockImplementationOnce(async () => {
      const pending = instance.snapshot().distribution.find((r) => r.provider === "podcast_index");
      assert.ok(pending);
      instance.saveDistribution(
        "podcast_index",
        { status: "needs_attention", notes: "Owner is investigating" },
        pending.revision,
      );

      return Response.json({ status: true, feedId: 123 });
    });

    return instance.runDistributionAction("podcast_index", "submit", failed.revision);
  });

  expect(result).toMatchObject({
    source: "owner",
    notes: "Owner is investigating",
    status: "needs_attention",
  });
});
