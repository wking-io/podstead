import { publishedText } from "./published";
import { commandData } from "./operation-response";
import { env } from "cloudflare:workers";
import { reset, runInDurableObject, evictDurableObject } from "cloudflare:test";
import { afterEach, expect, it, assert } from "vitest";
import { renderFeed } from "../src/render";
import { publicKey } from "../src/model";

afterEach(reset);

const owner = { id: "migration-test", kind: "owner" as const, source: "test", grants: [] };

it("reconstructs only released RSS, preserves private edits, schedules and mappings, and migrates twice safely", async () => {
  const slug = "legacy-show";
  await env.DIRECTORY.getByName("directory").create(slug);
  const stub = env.PODCASTS.getByName(slug);
  await stub.initialize(slug, "Public show");

  const asset = async (kind: "audio" | "image") => {
    const a = {
      key: `uploads/${slug}/${crypto.randomUUID()}.${kind === "audio" ? "mp3" : "png"}`,
      bytes: 8,
      type: kind === "audio" ? ("audio/mpeg" as const) : ("image/png" as const),
    };

    await env.PRIVATE.put(a.key, "ID3audio", { httpMetadata: { contentType: a.type } });
    await env.PUBLIC.put(publicKey(a.key), "ID3audio", { httpMetadata: { contentType: a.type } });

    return a;
  };

  const snapshot = await stub.saveShow(
    {
      title: "Public show",
      description: "Public description",
      author: "Owner",
      email: "owner@example.com",
      cover: await asset("image"),
      publicPages: true,
    },
    1,
  );

  const live = await stub.saveEpisode(
    crypto.randomUUID(),
    {
      title: "Public episode",
      description: "Public notes",
      audio: await asset("audio"),
      duration: 10,
    },
    0,
  );

  const audio = live.audio;
  assert.ok(audio);

  const future = await stub.saveEpisode(
    crypto.randomUUID(),
    { title: "Future episode", audio: await asset("audio") },
    0,
  );

  const invalidSchedule = await stub.saveEpisode(
    crypto.randomUUID(),
    { title: "Invalid legacy schedule" },
    0,
  );

  const draft = await stub.saveEpisode(crypto.randomUUID(), { title: "Never public" }, 0);
  const at = "2026-01-01T12:00:00.000Z";

  const feed = renderFeed(
    { ...snapshot.show, publicPages: true, website: null },
    [{ ...live, markers: [], publishAt: at }],
    env.PUBLIC_BASE_URL,
    new Date(at),
  );

  await env.PUBLIC.put(`shows/${slug}/feed.xml`, feed, {
    httpMetadata: { contentType: "application/rss+xml" },
  });
  await stub.saveEpisode(
    live.id,
    { ...live, title: "PRIVATE EDIT", status: "draft" },
    live.revision,
  );
  await stub.saveShow({ ...snapshot.show, title: "PRIVATE SHOW" }, snapshot.show.revision);
  await stub.saveDistribution(
    "apple",
    {
      status: "listed",
      listingUrl: "https://podcasts.apple.com/us/podcast/show/id123",
      notes: "Keep this",
    },
    0,
  );
  const scheduledAt = new Date(Date.now() + 86_400_000).toISOString();
  await runInDurableObject(stub, (_, state) => {
    const sql = state.storage.sql;

    for (const [id, status, date] of [
      [live.id, "published", at],
      [future.id, "scheduled", scheduledAt],
      [invalidSchedule.id, "scheduled", "invalid-date"],
    ]) {
      sql.exec(
        "UPDATE episodes SET status=?,publish_at=?,document=json_set(document,'$.status',?,'$.publishAt',?) WHERE id=?",
        status,
        date,
        status,
        date,
        id,
      );
    }

    sql.exec("UPDATE publication SET revision=9,publishedRevision=8,lastPublishedAt=?", at);
    sql.exec("INSERT INTO agent_uploads VALUES (?, ?, ?)", audio.key, "old-upload", live.id);
    sql.exec("INSERT OR IGNORE INTO public_assets VALUES (?)", publicKey(audio.key));
    sql.exec("DELETE FROM podcast_schema_migrations WHERE version=2");
  });
  await evictDurableObject(stub);
  const first = await stub.command("get_podcast", { slug }, owner);
  expect(first.ok, JSON.stringify(first)).toBe(true);
  const value = commandData("get_podcast", first).value;
  expect(value.show.title).toBe("PRIVATE SHOW");
  assert.ok(value.releasedShow);
  expect(value.releasedShow.title).toBe("Public show");

  const episode = commandData(
    "get_episode",
    await stub.command("get_episode", { slug, id: live.id }, owner),
  ).value;

  assert.ok(episode.released);
  expect(episode.working.title).toBe("PRIVATE EDIT");
  expect(episode.released.title).toBe("Public episode");
  expect(episode.publishedAt).toBe(at);
  expect(episode.released.guid).toBe(live.guid);
  expect(value.manifest.episodes[draft.id]).toBeUndefined();
  expect(value.releases).toHaveLength(1);
  expect(value.releases[0]).toMatchObject({
    episodeId: future.id,
    episodeRevision: future.revision,
    at: scheduledAt,
  });
  expect((await stub.snapshot()).distribution[0].notes).toBe("Keep this");
  expect(await stub.checkAgentUpload(audio.key, "old-upload")).toBe(live.id);
  expect(await publishedText(`shows/${slug}/feed.xml`)).toBe(feed);
  await evictDurableObject(stub);
  expect(
    commandData("get_podcast", await stub.command("get_podcast", { slug }, owner)).value.manifest,
  ).toEqual(value.manifest);
  expect(
    commandData("get_podcast", await stub.command("get_podcast", { slug }, owner)).value.releases,
  ).toHaveLength(1);

  const saved = await stub.command(
    "save_episode",
    {
      slug,
      id: live.id,
      revision: episode.working.revision,
      episode: { title: "Next draft" },
      idempotencyKey: crypto.randomUUID(),
    },
    owner,
  );

  expect(saved.ok).toBe(true);
  expect(commandData("save_episode", saved).value.revision).toBeGreaterThan(
    episode.released.revision,
  );
});
