import { readBytes } from "./http";
import { integrationError } from "./errors";
import { XMLParser } from "fast-xml-parser";
import { Effect, Schema, Option } from "effect";
import { Show, Episode, fail, Asset, integer, Timestamp } from "@podstead/contracts";
import type { Manifest } from "@podstead/contracts";
import { recordRevision } from "@podstead/worker/storage/revisions";
import { proposeRelease, transitionRelease } from "@podstead/core";
import type { Transaction } from "@podstead/core";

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
  | {
      kind: "not-required";
    }
  | {
      kind: "blocked";
      notes: typeof BlockedMigration.Type;
    }
  | {
      kind: "reconciled";
      notes: typeof ReconciledMigration.Type;
    };

function readMigration(storage: DurableObjectStorage): MigrationState {
  const row = storage.sql
    .exec<{
      document: string;
    }>("SELECT document FROM migration_notes WHERE id=1")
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
  event: {
    type: "reconciled";
    at: string;
    episodeCount: number;
  },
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

export function reconcileLegacy(storage: DurableObjectStorage, env: Env, tx: Transaction) {
  return Effect.gen(function* () {
    if (
      (yield* Effect.try({ try: () => readMigration(storage), catch: integrationError })).kind !==
      "blocked"
    ) {
      return;
    }

    const current = yield* Effect.try({ try: () => tx.show(), catch: integrationError });

    const object = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => env.PUBLIC.get(`shows/${current.slug}/feed.xml`),
        catch: integrationError,
      }),
      (object) =>
        object
          ? Effect.tryPromise({ try: () => object.body.cancel(), catch: integrationError }).pipe(
              Effect.ignore,
            )
          : Effect.void,
    );

    if (!object) {
      return yield* Effect.fail(
        fail(
          "Precondition",
          "Legacy published/scheduled documents have no public feed to reconcile. Export metadata and reconcile deliberately before publishing.",
        ),
      );
    }

    const channel = yield* readLegacyFeed(object);

    const asset = Effect.fn(function* (url: string, bytes?: number, type?: Asset["type"]) {
      const prefix = `${env.PUBLIC_BASE_URL.replace(/\/$/, "")}/media/${current.slug}/`;

      if (!url.startsWith(prefix)) {
        return yield* fail(
          "Precondition",
          "Legacy enclosure/artwork URL does not match this installation's immutable media path.",
        );
      }

      const publicKey = `media/${current.slug}/${url.slice(prefix.length)}`;

      if (!/^media\/[a-z0-9-]+\/[a-f0-9-]{36}\.(mp3|m4a|jpg|png)$/.test(publicKey)) {
        return yield* fail("Precondition", "Legacy media path is unsupported.");
      }

      const head = yield* Effect.tryPromise({
        try: () => env.PUBLIC.head(publicKey),
        catch: integrationError,
      });

      if (!head) {
        return yield* fail(
          "Precondition",
          "Referenced public media is missing. Restore it before migrating.",
        );
      }

      if (bytes !== undefined && head.size !== bytes) {
        return yield* fail("Precondition", "Legacy enclosure byte length differs from R2.");
      }

      return {
        key: publicKey.replace(/^media\//, "uploads/"),
        bytes: head.size,
        type:
          type ??
          (yield* Schema.decodeUnknownEffect(Asset.fields.type)(head.httpMetadata?.contentType)),
      };
    });

    const cover = channel["itunes:image"] ? yield* asset(channel["itunes:image"]["@_href"]) : null;

    const publicShow = yield* Effect.try({
      try: () => showFromFeed(current, channel, cover),
      catch: integrationError,
    });

    const legacy = yield* Effect.try({
      try: () =>
        storage.sql
          .exec<{
            document: string;
          }>("SELECT document FROM episodes")
          .toArray()
          .map((r) => Schema.decodeUnknownSync(legacyEpisode)(JSON.parse(r.document))),
      catch: integrationError,
    });

    const items = channel.item ?? [];

    const published: Array<{
      episode: typeof Episode.Type;
      at: string;
    }> = [];

    for (const item of items) {
      const guid = Schema.is(Schema.String)(item.guid) ? item.guid : item.guid["#text"];
      const original = legacy.find((e) => e.guid === guid);

      if (!original) {
        return yield* Effect.fail(
          fail(
            "Precondition",
            "A public episode has no matching local GUID. Migration requires reconciliation.",
          ),
        );
      }

      const enclosure = item.enclosure;

      const audio = yield* asset(
        enclosure["@_url"],
        Number(enclosure["@_length"]),
        enclosure["@_type"],
      );

      const episode = yield* Effect.try({
        try: () => episodeFromFeed(item, original, audio),
        catch: integrationError,
      });

      const date = Date.parse(item.pubDate);

      if (!Number.isFinite(date)) {
        return yield* Effect.fail(fail("Precondition", "Legacy publication date is invalid."));
      }

      published.push({ episode, at: new Date(date).toISOString() });
    }

    const latest = yield* Effect.tryPromise({
      try: () => env.PUBLIC.head(`shows/${current.slug}/feed.xml`),
      catch: integrationError,
    });

    if (latest?.etag !== object.etag) {
      return yield* Effect.fail(fail("Conflict", "Public feed changed during migration. Retry."));
    }

    yield* Effect.tryPromise({
      try: () => storage.setAlarm(Date.now() + 1000),
      catch: integrationError,
    });
    yield* Effect.try({
      try: () =>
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
        }),
      catch: integrationError,
    });

    const next = (yield* Effect.try({ try: () => tx.pendingReleases(), catch: integrationError }))
      .flatMap((r) => (r.status === "scheduled" && r.at ? [Date.parse(r.at)] : []))
      .sort((a, b) => a - b)[0];

    if (next) {
      yield* Effect.tryPromise({ try: () => storage.setAlarm(next), catch: integrationError });
    }
  }).pipe(Effect.scoped);
}

function readLegacyFeed(object: R2ObjectBody) {
  return Effect.gen(function* () {
    if (object.size > 32 * 1024 * 1024) {
      return yield* Effect.fail(
        fail("Precondition", "Legacy feed exceeds the automatic migration size limit."),
      );
    }

    const xml = new TextDecoder().decode(
      (yield* readBytes(object.body, 32 * 1024 * 1024)) ?? new Uint8Array(),
    );

    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
      return yield* Effect.fail(
        fail("Precondition", "Legacy feed includes unsupported XML declarations."),
      );
    }

    const parsed = yield* Effect.try({
      try: () =>
        Schema.decodeUnknownOption(legacyFeed)(
          new XMLParser({
            ignoreAttributes: false,
            parseTagValue: false,
            trimValues: false,
            isArray: (name) => name === "item",
          }).parse(xml),
        ),
      catch: integrationError,
    });

    if (Option.isNone(parsed)) {
      return yield* Effect.fail(
        fail(
          "Precondition",
          "Cannot read the existing public feed. Public objects were preserved.",
        ),
      );
    }

    return parsed.value.rss.channel;
  });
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
