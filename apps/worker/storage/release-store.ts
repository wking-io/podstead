import { Effect } from "effect";
import {
  DomainError,
  Episode as EpisodeSchema,
  Show as ShowSchema,
  fail,
  ManifestSchema,
  Timestamp,
} from "@podstead/contracts";
import type { Show, Episode } from "@podstead/contracts";
import { Repository, ReleaseStateSchema, isPendingRelease } from "@podstead/core";
import type { Transaction } from "@podstead/core";
import { Schema } from "effect";
import { recordRevision } from "./revisions";

type Row = { document: string };

export const storageError = (cause: unknown) =>
  cause instanceof DomainError
    ? cause
    : fail("Storage", "Storage operation failed. Retry with the same idempotency key.");

export function releaseStore(storage: DurableObjectStorage) {
  const sql = storage.sql;
  storage.transactionSync(() => {
    sql.exec(`CREATE TABLE IF NOT EXISTS released_manifest (id INTEGER PRIMARY KEY CHECK(id=1), document TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS releases (id TEXT PRIMARY KEY, document TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS command_receipts (key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, document TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS audit_records (seq INTEGER PRIMARY KEY AUTOINCREMENT, document TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS upload_sessions (key TEXT PRIMARY KEY, document TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS preview_tokens (hash TEXT PRIMARY KEY, key TEXT NOT NULL, principal TEXT NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS migration_notes (id INTEGER PRIMARY KEY, document TEXT NOT NULL);`);

    sql.exec(`CREATE INDEX IF NOT EXISTS releases_pending ON releases(id)
      WHERE json_extract(document,'$.status') IN ('queued','scheduled','publishing')`);
    sql.exec(`CREATE INDEX IF NOT EXISTS releases_episode_acceptance ON releases(json_extract(document,'$.episodeId'),id)
      WHERE json_extract(document,'$.episodeId') IS NOT NULL
        AND json_extract(document,'$.acceptedAt') IS NOT NULL AND json_extract(document,'$.status') != 'cancelled'`);
    sql.exec("DROP INDEX IF EXISTS releases_acceptance");
    sql.exec(
      "CREATE INDEX IF NOT EXISTS episodes_guid ON episodes(json_extract(document,'$.guid'))",
    );

    const migrated = sql
      .exec("SELECT version FROM podcast_schema_migrations WHERE version=2")
      .toArray().length;

    if (!migrated) {
      const legacy = sql.exec("SELECT id FROM episodes WHERE status != 'draft'").toArray();
      sql.exec(
        "INSERT OR IGNORE INTO released_manifest VALUES (1, ?)",
        JSON.stringify({ generation: 0, show: null, episodes: {} }),
      );

      if (
        legacy.length ||
        sql.exec("SELECT id FROM publication WHERE publishedRevision >= 0").toArray().length
      ) {
        sql.exec(
          "INSERT OR IGNORE INTO migration_notes VALUES (1, ?)",
          JSON.stringify({
            blocked: true,
            message:
              "Legacy public content needs reconciliation against the public feed before release jobs can run. Existing public objects are preserved.",
            episodeCount: legacy.length,
          }),
        );
      }

      sql.exec("INSERT INTO podcast_schema_migrations VALUES (2)");
    }
  });

  const read = (query: string, ...params: Array<SqlStorageValue>): Schema.Json => {
    const row = sql.exec<Row>(query, ...params).toArray()[0];

    return row ? Schema.decodeUnknownSync(Schema.Json)(JSON.parse(row.document)) : null;
  };

  const show = Schema.decodeUnknownSync(ShowSchema);
  const episode = Schema.decodeUnknownSync(EpisodeSchema);

  function revision(kind: "show", id: string, revision: number): Show | null;
  function revision(kind: "episode", id: string, revision: number): Episode | null;
  function revision(kind: "show" | "episode", id: string, revision: number) {
    const value = read(
      "SELECT document FROM podcast_revisions WHERE kind=? AND resource_id=? AND revision=?",
      kind,
      id,
      revision,
    );

    return value ? (kind === "show" ? show(value) : episode(value)) : null;
  }

  const readReleases = (query: string, ...params: Array<SqlStorageValue>) =>
    sql
      .exec<Row>(query, ...params)
      .toArray()
      .map((row) => Schema.decodeUnknownSync(ReleaseStateSchema)(JSON.parse(row.document)));

  const tx: Transaction = {
    nextRevision: (kind, id) =>
      sql
        .exec<{ n: number }>(
          "SELECT COALESCE(MAX(revision),0)+1 AS n FROM podcast_revisions WHERE kind=? AND resource_id=?",
          kind,
          id,
        )
        .one().n,
    show: () => show(read("SELECT document FROM config WHERE id=1")),
    saveShow(value) {
      recordRevision(sql, "show", value.slug, value.revision, JSON.stringify(value));
      sql.exec("UPDATE config SET document=? WHERE id=1", JSON.stringify(value));
    },
    episode: (id) => {
      const value = read("SELECT document FROM episodes WHERE id=?", id);

      return value ? episode(value) : null;
    },
    saveEpisode(value) {
      if (
        sql
          .exec(
            "SELECT id FROM episodes WHERE json_extract(document,'$.guid')=? AND id!=? LIMIT 1",
            value.guid,
            value.id,
          )
          .toArray().length
      ) {
        throw fail(
          "Conflict",
          "This episode GUID already exists in the podcast. Reuse the existing episode instead of importing a duplicate.",
        );
      }

      if (
        value.audio &&
        sql
          .exec("SELECT id FROM episodes WHERE audio_key=? AND id!=?", value.audio.key, value.id)
          .toArray().length
      ) {
        throw fail("Validation", "This audio is already attached to another episode.");
      }

      recordRevision(sql, "episode", value.id, value.revision, JSON.stringify(value));
      sql.exec(
        "INSERT INTO episodes VALUES (?, ?, 'draft', NULL, ?) ON CONFLICT(id) DO UPDATE SET document=excluded.document, audio_key=excluded.audio_key",
        value.id,
        JSON.stringify(value),
        value.audio?.key ?? null,
      );
    },
    revision,
    manifest: () =>
      Schema.decodeUnknownSync(ManifestSchema)(
        read("SELECT document FROM released_manifest WHERE id=1"),
      ),
    saveManifest(value) {
      sql.exec("UPDATE released_manifest SET document=? WHERE id=1", JSON.stringify(value));
      sql.exec(
        "UPDATE publication SET revision=?, publishedRevision=?, lastPublishedAt=?, error=NULL WHERE id=1",
        value.generation,
        value.generation,
        new Date().toISOString(),
      );
    },
    release: (id) =>
      Schema.decodeUnknownSync(Schema.NullOr(ReleaseStateSchema))(
        read("SELECT document FROM releases WHERE id=?", id),
      ),
    pendingReleases: () =>
      readReleases(
        "SELECT document FROM releases WHERE json_extract(document,'$.status') IN ('queued','scheduled','publishing') ORDER BY id",
      ).filter(isPendingRelease),
    saveRelease(value) {
      sql.exec(
        "INSERT INTO releases VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET document=excluded.document",
        value.id,
        JSON.stringify(value),
      );
    },
    receipt(key) {
      const row = sql
        .exec<Row & { fingerprint: string }>(
          "SELECT fingerprint, document FROM command_receipts WHERE key=?",
          key,
        )
        .toArray()[0];

      return row
        ? {
            fingerprint: row.fingerprint,
            result: Schema.decodeUnknownSync(Schema.Json)(JSON.parse(row.document)),
          }
        : null;
    },
    saveReceipt(key, fingerprint, result) {
      sql.exec(
        "INSERT INTO command_receipts VALUES (?, ?, ?)",
        key,
        fingerprint,
        JSON.stringify(result),
      );
    },
    audit(value) {
      sql.exec("INSERT INTO audit_records (document) VALUES (?)", JSON.stringify(value));
    },
  };

  return {
    tx,
    allReleases: () => readReleases("SELECT document FROM releases ORDER BY id"),
    firstAcceptance: (episodeId: string) => {
      const row = sql
        .exec<{ acceptedAt: string }>(
          "SELECT json_extract(document,'$.acceptedAt') AS acceptedAt FROM releases WHERE json_extract(document,'$.episodeId')=? AND json_extract(document,'$.episodeId') IS NOT NULL AND json_extract(document,'$.acceptedAt') IS NOT NULL AND json_extract(document,'$.status') != 'cancelled' ORDER BY id LIMIT 1",
          episodeId,
        )
        .toArray()[0];

      return row ? Schema.decodeUnknownSync(Timestamp)(row.acceptedAt) : null;
    },
    history: (after: string) =>
      readReleases("SELECT document FROM releases WHERE id > ? ORDER BY id LIMIT 51", after),
    service: Repository.of({
      transaction: (f) =>
        Effect.try({ try: () => storage.transactionSync(() => f(tx)), catch: storageError }),
    }),
  };
}
