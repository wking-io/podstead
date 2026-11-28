import { XMLParser } from "fast-xml-parser";
import { Schema } from "effect";
import { Show, Episode, fail, type Asset, type Manifest, type Release } from "@r2cast/contracts";
import { recordRevision } from "@r2cast/worker/storage/revisions";
import type { Transaction } from "@r2cast/core";

// Legacy documents are mutable and are not historical publication evidence.
// Reconstruct only fields actually present in R2's current feed. Keep working
// documents untouched, and record the reconstruction explicitly in the audit.
export async function reconcileLegacy(storage: DurableObjectStorage, env: Env, tx: Transaction) {
  const pending = () =>
    storage.sql
      .exec("SELECT id FROM migration_notes WHERE id=1 AND json_extract(document,'$.blocked')=1")
      .toArray().length > 0;
  if (!pending()) return;
  const current = tx.show();
  const object = await env.PUBLIC.get(`shows/${current.slug}/feed.xml`);
  if (!object)
    throw fail(
      "Precondition",
      "Legacy published/scheduled documents have no public feed to reconcile. Export metadata and reconcile deliberately before publishing.",
    );
  if (object.size > 32 * 1024 * 1024)
    throw fail("Precondition", "Legacy feed exceeds the automatic migration size limit.");
  const xml = await object.text();
  if (/<!DOCTYPE|<!ENTITY/i.test(xml))
    throw fail("Precondition", "Legacy feed includes unsupported XML declarations.");
  const channel = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    trimValues: false,
  }).parse(xml)?.rss?.channel;
  if (!channel || typeof channel.title !== "string")
    throw fail(
      "Precondition",
      "Cannot read the existing public feed. Public objects were preserved.",
    );
  const asset = async (url: string, bytes?: number, type?: Asset["type"]): Promise<Asset> => {
    const prefix = `${env.PUBLIC_BASE_URL.replace(/\/$/, "")}/media/${current.slug}/`;
    if (typeof url !== "string" || !url.startsWith(prefix))
      throw fail(
        "Precondition",
        "Legacy enclosure/artwork URL does not match this installation's immutable media path.",
      );
    const publicKey = `media/${current.slug}/${url.slice(prefix.length)}`;
    if (!/^media\/[a-z0-9-]+\/[a-f0-9-]{36}\.(mp3|m4a|jpg|png)$/.test(publicKey))
      throw fail("Precondition", "Legacy media path is unsupported.");
    const head = await env.PUBLIC.head(publicKey);
    if (!head)
      throw fail(
        "Precondition",
        "Referenced public media is missing. Restore it before migrating.",
      );
    if (bytes !== undefined && head.size !== bytes)
      throw fail("Precondition", "Legacy enclosure byte length differs from R2.");
    return {
      key: publicKey.replace(/^media\//, "uploads/"),
      bytes: head.size,
      type: type ?? (head.httpMetadata?.contentType as Asset["type"]),
    };
  };
  const publicShow = Schema.decodeUnknownSync(Show)({
    ...current,
    title: channel.title,
    description: channel.description ?? "",
    author: channel["itunes:author"] ?? "",
    email: channel["itunes:owner"]?.["itunes:email"] ?? "",
    language: channel.language ?? "en",
    category: channel["itunes:category"]?.["@_text"] ?? "Society & Culture",
    explicit: channel["itunes:explicit"] === "true",
    type: channel["itunes:type"] ?? "episodic",
    cover: channel["itunes:image"]?.["@_href"]
      ? await asset(channel["itunes:image"]["@_href"])
      : null,
    publicPages: true,
    website: null,
    feedLimit: 1000,
  });
  const legacy = storage.sql
    .exec<{ document: string }>("SELECT document FROM episodes")
    .toArray()
    .map((r) => JSON.parse(r.document));
  const items = channel.item ? (Array.isArray(channel.item) ? channel.item : [channel.item]) : [];
  const published: { episode: typeof Episode.Type; at: string }[] = [];
  for (const item of items) {
    const guid = typeof item.guid === "string" ? item.guid : item.guid?.["#text"];
    const original = legacy.find((e) => e.guid === guid);
    if (!original)
      throw fail(
        "Precondition",
        "A public episode has no matching local GUID. Migration requires reconciliation.",
      );
    const enclosure = item.enclosure;
    const audio = await asset(
      enclosure?.["@_url"],
      Number(enclosure?.["@_length"]),
      enclosure?.["@_type"],
    );
    const episode = Schema.decodeUnknownSync(Episode)({
      ...original,
      title: item.title,
      description: item.description ?? "",
      audio,
      duration: Number(item["itunes:duration"] ?? 0),
      explicit: item["itunes:explicit"] === "true",
      type: item["itunes:episodeType"] ?? "full",
      season: item["itunes:season"] ? Number(item["itunes:season"]) : null,
      number: item["itunes:episode"] ? Number(item["itunes:episode"]) : null,
      markers: [],
    });
    const date = Date.parse(item.pubDate);
    if (!Number.isFinite(date)) throw fail("Precondition", "Legacy publication date is invalid.");
    published.push({ episode, at: new Date(date).toISOString() });
  }
  // Guard against a concurrent feed replacement during asynchronous media HEADs.
  const latest = await env.PUBLIC.head(`shows/${current.slug}/feed.xml`);
  if (latest?.etag !== object.etag)
    throw fail("Conflict", "Public feed changed during migration. Retry.");
  await storage.setAlarm(Date.now() + 1000);
  storage.transactionSync(() => {
    if (!pending()) return;
    const show = { ...publicShow, revision: tx.nextRevision("show", current.slug) };
    recordRevision(storage.sql, "show", current.slug, show.revision, JSON.stringify(show));
    const manifest: Manifest = { generation: 0, show: show.revision, episodes: {} };
    for (const { episode, at } of published) {
      const value = { ...episode, revision: tx.nextRevision("episode", episode.id) };
      recordRevision(storage.sql, "episode", value.id, value.revision, JSON.stringify(value));
      manifest.episodes[value.id] = { revision: value.revision, publishedAt: at };
    }
    tx.saveManifest(manifest);
    for (const episode of legacy.filter(
      (e) => e.status === "scheduled" && e.publishAt && Date.parse(e.publishAt) > Date.now(),
    )) {
      const release: Release = {
        id: crypto.randomUUID(),
        slug: current.slug,
        showRevision: null,
        episodeId: episode.id,
        episodeRevision: episode.revision,
        expectedShow: manifest.show,
        expectedEpisode: manifest.episodes[episode.id]?.revision ?? null,
        withdraw: false,
        status: "scheduled",
        actor: "legacy-owner",
        authority: ["legacy-schedule"],
        acceptedAt: new Date().toISOString(),
        at: episode.publishAt,
        createdAt: new Date().toISOString(),
        attempts: 0,
        error: null,
        snapshot: null,
        completedAt: null,
      };
      tx.saveRelease(release);
    }
    storage.sql.exec(
      "UPDATE migration_notes SET document=? WHERE id=1",
      JSON.stringify({
        blocked: false,
        policy:
          "Reconstructed released metadata from the existing public feed; working documents preserved. Unrepresented historical episodes remain private until explicitly released.",
        reconciledAt: new Date().toISOString(),
        episodeCount: published.length,
      }),
    );
    tx.audit({
      actor: "migration",
      source: "migration-v2",
      operation: "reconstruct-public-feed",
      resource: current.slug,
      time: new Date().toISOString(),
      before: null,
      after: show.revision,
      releaseId: null,
    });
  });
  const next = tx
    .releases()
    .filter((r) => r.status === "scheduled")
    .map((r) => Date.parse(r.at!))
    .sort((a, b) => a - b)[0];
  if (next) await storage.setAlarm(next);
}
