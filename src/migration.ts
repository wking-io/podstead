import { XMLParser } from "fast-xml-parser";
import { Schema, Option } from "effect";
import { Show, Episode, fail, Asset, integer, Timestamp } from "@r2cast/contracts";
import type { Manifest } from "@r2cast/contracts";
import { recordRevision } from "@r2cast/worker/storage/revisions";
import { proposeRelease, transitionRelease } from "@r2cast/core";
import type { Transaction } from "@r2cast/core";

const legacyItem = Schema.Struct({
  guid: Schema.Union([Schema.String, Schema.Struct({ "#text": Schema.String })]),
  title: Schema.String,
  description: Schema.optionalKey(Schema.String),
  pubDate: Schema.String,
  enclosure: Schema.Struct({
    "@_url": Schema.String,
    "@_length": Schema.String,
    "@_type": Asset.fields.type,
  }),
  "itunes:duration": Schema.optionalKey(Schema.String),
  "itunes:explicit": Schema.optionalKey(Schema.String),
  "itunes:episodeType": Schema.optionalKey(Schema.String),
  "itunes:season": Schema.optionalKey(Schema.String),
  "itunes:episode": Schema.optionalKey(Schema.String),
});

const legacyFeed = Schema.Struct({
  rss: Schema.Struct({
    channel: Schema.Struct({
      title: Schema.String,
      description: Schema.optionalKey(Schema.String),
      language: Schema.optionalKey(Schema.String),
      "itunes:author": Schema.optionalKey(Schema.String),
      "itunes:owner": Schema.optionalKey(
        Schema.Struct({ "itunes:email": Schema.optionalKey(Schema.String) }),
      ),
      "itunes:category": Schema.optionalKey(Schema.Struct({ "@_text": Schema.String })),
      "itunes:explicit": Schema.optionalKey(Schema.String),
      "itunes:type": Schema.optionalKey(Schema.String),
      "itunes:image": Schema.optionalKey(Schema.Struct({ "@_href": Schema.String })),
      item: Schema.optionalKey(Schema.Array(legacyItem)),
    }),
  }),
});

const legacyEpisode = Schema.Struct({
  ...Episode.fields,
  status: Schema.optionalKey(Schema.Literals(["draft", "published", "scheduled"])),
  publishAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const BlockedMigration = Schema.Struct({
  blocked: Schema.Literal(true),
  message: Schema.String,
  episodeCount: integer(),
});

const ReconciledMigration = Schema.Struct({
  blocked: Schema.Literal(false),
  policy: Schema.String,
  reconciledAt: Timestamp,
  episodeCount: integer(),
});

const MigrationNotes = Schema.Union([BlockedMigration, ReconciledMigration]);

export type MigrationState =
  | { kind: "not-required" }
  | { kind: "blocked"; notes: typeof BlockedMigration.Type }
  | { kind: "reconciled"; notes: typeof ReconciledMigration.Type };

function readMigration(storage: DurableObjectStorage): MigrationState {
  const row = storage.sql
    .exec<{ document: string }>("SELECT document FROM migration_notes WHERE id=1")
    .toArray()[0];

  return migrationState(row?.document ?? null);
}

export function migrationState(document: string | null): MigrationState {
  if (document === null) {
    return { kind: "not-required" };
  }

  const notes = Schema.decodeUnknownSync(MigrationNotes)(JSON.parse(document));

  return notes.blocked ? { kind: "blocked", notes } : { kind: "reconciled", notes };
}

export function transitionMigration(
  state: MigrationState,
  event: { type: "reconciled"; at: string; episodeCount: number },
) {
  if (state.kind !== "blocked") {
    throw fail("Conflict", "Legacy publication was already reconciled.");
  }

  return ReconciledMigration.make({
    blocked: false,
    policy:
      "Reconstructed released metadata from the existing public feed; working documents preserved. Unrepresented historical episodes remain private until explicitly released.",
    reconciledAt: event.at,
    episodeCount: event.episodeCount,
  });
}

// Legacy documents are mutable and are not historical publication evidence.
// Reconstruct only fields actually present in R2's current feed. Keep working
// documents untouched, and record the reconstruction explicitly in the audit.
export async function reconcileLegacy(storage: DurableObjectStorage, env: Env, tx: Transaction) {
  if (readMigration(storage).kind !== "blocked") {
    return;
  }

  const current = tx.show();
  const object = await env.PUBLIC.get(`shows/${current.slug}/feed.xml`);

  if (!object) {
    throw fail(
      "Precondition",
      "Legacy published/scheduled documents have no public feed to reconcile. Export metadata and reconcile deliberately before publishing.",
    );
  }

  const channel = await readLegacyFeed(object);

  const asset = async (url: string, bytes?: number, type?: Asset["type"]): Promise<Asset> => {
    const prefix = `${env.PUBLIC_BASE_URL.replace(/\/$/, "")}/media/${current.slug}/`;

    if (!url.startsWith(prefix)) {
      throw fail(
        "Precondition",
        "Legacy enclosure/artwork URL does not match this installation's immutable media path.",
      );
    }

    const publicKey = `media/${current.slug}/${url.slice(prefix.length)}`;

    if (!/^media\/[a-z0-9-]+\/[a-f0-9-]{36}\.(mp3|m4a|jpg|png)$/.test(publicKey)) {
      throw fail("Precondition", "Legacy media path is unsupported.");
    }

    const head = await env.PUBLIC.head(publicKey);

    if (!head) {
      throw fail(
        "Precondition",
        "Referenced public media is missing. Restore it before migrating.",
      );
    }

    if (bytes !== undefined && head.size !== bytes) {
      throw fail("Precondition", "Legacy enclosure byte length differs from R2.");
    }

    return {
      key: publicKey.replace(/^media\//, "uploads/"),
      bytes: head.size,
      type: type ?? Schema.decodeUnknownSync(Asset.fields.type)(head.httpMetadata?.contentType),
    };
  };

  const cover = channel["itunes:image"] ? await asset(channel["itunes:image"]["@_href"]) : null;
  const publicShow = showFromFeed(current, channel, cover);

  const legacy = storage.sql
    .exec<{ document: string }>("SELECT document FROM episodes")
    .toArray()
    .map((r) => Schema.decodeUnknownSync(legacyEpisode)(JSON.parse(r.document)));

  const items = channel.item ?? [];
  const published: Array<{ episode: typeof Episode.Type; at: string }> = [];

  for (const item of items) {
    const guid = Schema.is(Schema.String)(item.guid) ? item.guid : item.guid["#text"];
    const original = legacy.find((e) => e.guid === guid);

    if (!original) {
      throw fail(
        "Precondition",
        "A public episode has no matching local GUID. Migration requires reconciliation.",
      );
    }

    const enclosure = item.enclosure;

    const audio = await asset(
      enclosure["@_url"],
      Number(enclosure["@_length"]),
      enclosure["@_type"],
    );

    const episode = episodeFromFeed(item, original, audio);

    const date = Date.parse(item.pubDate);

    if (!Number.isFinite(date)) {
      throw fail("Precondition", "Legacy publication date is invalid.");
    }

    published.push({ episode, at: new Date(date).toISOString() });
  }

  // Guard against a concurrent feed replacement during asynchronous media HEADs.
  const latest = await env.PUBLIC.head(`shows/${current.slug}/feed.xml`);

  if (latest?.etag !== object.etag) {
    throw fail("Conflict", "Public feed changed during migration. Retry.");
  }

  await storage.setAlarm(Date.now() + 1000);
  storage.transactionSync(() => {
    const migration = readMigration(storage);

    if (migration.kind !== "blocked") {
      return;
    }

    const show = { ...publicShow, revision: tx.nextRevision("show", current.slug) };
    recordRevision(storage.sql, "show", current.slug, show.revision, JSON.stringify(show));
    const manifest: Manifest = { generation: 0, show: show.revision, episodes: {} };

    for (const { episode, at } of published) {
      const value = { ...episode, revision: tx.nextRevision("episode", episode.id) };
      recordRevision(storage.sql, "episode", value.id, value.revision, JSON.stringify(value));
      manifest.episodes[value.id] = { revision: value.revision, publishedAt: at };
    }

    tx.saveManifest(manifest);

    for (const episode of legacy) {
      if (
        episode.status !== "scheduled" ||
        !episode.publishAt ||
        !(Date.parse(episode.publishAt) > Date.now())
      ) {
        continue;
      }

      const now = new Date().toISOString();

      const proposal = proposeRelease({
        id: crypto.randomUUID(),
        slug: current.slug,
        showRevision: null,
        episodeId: episode.id,
        episodeRevision: episode.revision,
        expectedShow: manifest.show,
        expectedEpisode: manifest.episodes[episode.id]?.revision ?? null,
        withdraw: false,
        actor: "legacy-owner",
        createdAt: now,
      });

      const release = transitionRelease(proposal, {
        type: "schedule",
        actor: "legacy-owner",
        authority: ["legacy-schedule"],
        acceptedAt: now,
        at: episode.publishAt,
      });

      tx.saveRelease(release);
    }

    storage.sql.exec(
      "UPDATE migration_notes SET document=? WHERE id=1",
      JSON.stringify(
        transitionMigration(migration, {
          type: "reconciled",
          at: new Date().toISOString(),
          episodeCount: published.length,
        }),
      ),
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
    .flatMap((r) => (r.status === "scheduled" && r.at ? [Date.parse(r.at)] : []))
    .sort((a, b) => a - b)[0];

  if (next) {
    await storage.setAlarm(next);
  }
}

async function readLegacyFeed(object: R2ObjectBody) {
  if (object.size > 32 * 1024 * 1024) {
    throw fail("Precondition", "Legacy feed exceeds the automatic migration size limit.");
  }

  const xml = await object.text();

  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw fail("Precondition", "Legacy feed includes unsupported XML declarations.");
  }

  const parsed = Schema.decodeUnknownOption(legacyFeed)(
    new XMLParser({
      ignoreAttributes: false,
      parseTagValue: false,
      trimValues: false,
      isArray: (name) => name === "item",
    }).parse(xml),
  );

  if (Option.isNone(parsed)) {
    throw fail(
      "Precondition",
      "Cannot read the existing public feed. Public objects were preserved.",
    );
  }

  return parsed.value.rss.channel;
}

function showFromFeed(
  current: Show,
  channel: typeof legacyFeed.Type.rss.channel,
  cover: Asset | null,
) {
  return Schema.decodeUnknownSync(Show)({
    ...current,
    title: channel.title,
    description: channel.description ?? "",
    author: channel["itunes:author"] ?? "",
    email: channel["itunes:owner"]?.["itunes:email"] ?? "",
    language: channel.language ?? "en",
    category: channel["itunes:category"]?.["@_text"] ?? "Society & Culture",
    explicit: channel["itunes:explicit"] === "true",
    type: channel["itunes:type"] ?? "episodic",
    cover,
    publicPages: true,
    website: null,
    feedLimit: 1000,
  });
}

function episodeFromFeed(item: typeof legacyItem.Type, original: Episode, audio: Asset) {
  return Schema.decodeUnknownSync(Episode)({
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
}
