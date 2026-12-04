import { createHash } from "node:crypto";
import { Effect, Schema as S } from "effect";
import {
  DistributionRecord,
  Episode,
  Id,
  Key,
  ManifestSchema,
  Provider,
  Slug,
  Timestamp,
  fail,
  integer,
} from "@podstead/contracts";
import type { Input, Output, Show } from "@podstead/contracts";
import { ReleaseStateSchema } from "@podstead/core";
import { storageError } from "@podstead/worker/storage/release-store";
import { decodeStoredShow } from "@podstead/worker/storage/stored-show";
import { timedR2 } from "./r2-timeouts";
import type { ReleaseService } from "./release-service";

const BackupHeader = S.Struct({
  format: S.Literal(3),
  slug: Slug,
});

const ConfigRow = S.Struct({
  id: S.Literal(1),
  document: S.String,
});

const EpisodeRow = S.Struct({
  id: Id,
  document: S.String,
  audio_key: S.NullOr(Key),
});

const RevisionRow = S.Struct({
  kind: S.Literals(["show", "episode"]),
  resource_id: Id,
  revision: integer(1),
  document: S.String,
});

const ManifestRow = S.Struct({
  id: S.Literal(1),
  document: S.String,
  published_at: S.NullOr(Timestamp),
});

const ReleaseRow = S.Struct({
  id: Id,
  document: S.String,
});

const ReceiptRow = S.Struct({
  key: S.String.check(S.isMinLength(1)),
  fingerprint: S.String.check(S.isMinLength(1)),
  document: S.String,
});

const AuditRow = S.Struct({
  seq: integer(1),
  document: S.String,
});

const PublicAssetRow = S.Struct({
  key: Key,
});

const DistributionRow = S.Struct({
  provider: Provider,
  document: S.String,
});

const BackupRecord = S.Union([
  S.Struct({ table: S.Literal("config"), values: ConfigRow }),
  S.Struct({ table: S.Literal("episodes"), values: EpisodeRow }),
  S.Struct({ table: S.Literal("podcast_revisions"), values: RevisionRow }),
  S.Struct({ table: S.Literal("released_manifest"), values: ManifestRow }),
  S.Struct({ table: S.Literal("releases"), values: ReleaseRow }),
  S.Struct({ table: S.Literal("command_receipts"), values: ReceiptRow }),
  S.Struct({ table: S.Literal("audit_records"), values: AuditRow }),
  S.Struct({ table: S.Literal("public_assets"), values: PublicAssetRow }),
  S.Struct({ table: S.Literal("distribution"), values: DistributionRow }),
]);

const decodeJson = <A>(schema: S.Decoder<A>, raw: string, context: string): A => {
  try {
    return S.decodeUnknownSync(S.fromJsonString(schema), { onExcessProperty: "error" })(raw);
  } catch {
    throw fail("Validation", `Invalid ${context} in backup.`);
  }
};

const decodeShowJson = (raw: string, context: string): Show => {
  try {
    return decodeStoredShow(S.decodeUnknownSync(S.fromJsonString(S.Json))(raw), {
      onExcessProperty: "error",
    });
  } catch {
    throw fail("Validation", `Invalid ${context} in backup.`);
  }
};

const decodeJsonLoose = <A>(schema: S.Decoder<A>, raw: string, context: string): A => {
  try {
    return S.decodeUnknownSync(S.fromJsonString(schema))(raw);
  } catch {
    throw fail("Validation", `Invalid ${context} in backup.`);
  }
};

function episodeIdentity(row: typeof EpisodeRow.Type) {
  const episode = decodeJson(Episode, row.document, `episode ${row.id}`);

  if (episode.id !== row.id || (episode.audio?.key ?? null) !== row.audio_key) {
    throw fail("Validation", `Episode row mismatch for ${row.id}.`);
  }

  return { id: row.id, guid: episode.guid, audio: row.audio_key };
}

function revisionIdentity(row: typeof RevisionRow.Type, slug: string) {
  if (row.kind === "show") {
    const show = decodeShowJson(row.document, `show revision ${row.revision}`);

    if (row.resource_id !== slug || show.slug !== slug || show.revision !== row.revision) {
      throw fail("Validation", `Show revision mismatch at revision ${row.revision}.`);
    }
  } else {
    const episode = decodeJson(
      Episode,
      row.document,
      `episode revision ${row.resource_id}@${row.revision}`,
    );

    if (episode.id !== row.resource_id || episode.revision !== row.revision) {
      throw fail("Validation", `Episode revision mismatch for ${row.resource_id}@${row.revision}.`);
    }
  }

  return { id: JSON.stringify([row.kind, row.resource_id, row.revision]) };
}

function resolveReleasedContent(
  manifest: typeof ManifestSchema.Type,
  revision: (kind: string, resource: string, version: number) => string | undefined,
  slug: string,
) {
  if (manifest.show === null) {
    return { releasedShow: null, releasedEpisodes: [] };
  }

  const showDocument = revision("show", slug, manifest.show);

  if (!showDocument) {
    throw fail("Validation", `Released show revision ${manifest.show} is missing from backup.`);
  }

  const releasedShow = decodeShowJson(showDocument, "released show");

  const releasedEpisodes = Object.entries(manifest.episodes)
    .sort(
      ([leftId, left], [rightId, right]) =>
        right.publishedAt.localeCompare(left.publishedAt) || rightId.localeCompare(leftId),
    )
    .slice(0, releasedShow.feedLimit)
    .map(([id, ref]) => {
      const document = revision("episode", id, ref.revision);

      if (!document) {
        throw fail(
          "Validation",
          `Released episode revision ${id}@${ref.revision} is missing from backup.`,
        );
      }

      const episode = decodeJson(Episode, document, "released episode");

      if (!episode.audio) {
        throw fail("Validation", `Released episode ${id}@${ref.revision} is missing audio.`);
      }

      return { ...episode, publishAt: ref.publishedAt };
    });

  return { releasedShow, releasedEpisodes };
}

type RecordIdentity = { id: string; guid?: string; audio?: string | null };

function recordIdentity(record: typeof BackupRecord.Type, slug: string): RecordIdentity {
  switch (record.table) {
    case "config":
      if (decodeShowJson(record.values.document, "config").slug !== slug) {
        throw fail("Validation", `Config slug does not match "${slug}".`);
      }

      return { id: "1" };
    case "episodes":
      return episodeIdentity(record.values);
    case "podcast_revisions":
      return revisionIdentity(record.values, slug);
    case "released_manifest":
      decodeJson(ManifestSchema, record.values.document, "released_manifest");

      return { id: "1" };
    case "releases": {
      const release = decodeJson(
        ReleaseStateSchema,
        record.values.document,
        `release ${record.values.id}`,
      );

      if (release.id !== record.values.id || release.slug !== slug) {
        throw fail("Validation", `Release row mismatch for ${record.values.id}.`);
      }

      return { id: record.values.id };
    }

    case "command_receipts":
      decodeJsonLoose(S.Json, record.values.document, `command receipt ${record.values.key}`);

      return { id: record.values.key };
    case "audit_records":
      decodeJsonLoose(S.Json, record.values.document, `audit record ${record.values.seq}`);

      return { id: String(record.values.seq) };
    case "public_assets":
      if (!record.values.key.startsWith(`media/${slug}/`)) {
        throw fail(
          "Validation",
          `Public asset key "${record.values.key}" does not belong to show "${slug}".`,
        );
      }

      return { id: record.values.key };
    case "distribution":
      if (
        decodeJson(DistributionRecord, record.values.document, "distribution").provider !==
        record.values.provider
      ) {
        throw fail("Validation", `Distribution provider mismatch for ${record.values.provider}.`);
      }

      return { id: record.values.provider };
  }
}

function stageLine(sql: SqlStorage, session: string, slug: string, line: string, index: number) {
  if (index === 0) {
    if (decodeJson(BackupHeader, line, "backup header").slug !== slug) {
      throw fail("Validation", `Backup header does not match target "${slug}".`);
    }

    return;
  }

  const record = decodeJson(BackupRecord, line, `record at line ${index + 1}`);
  const identity = recordIdentity(record, slug);

  const result = sql.exec(
    "INSERT OR IGNORE INTO restore_entries (session,kind,id,body,guid,audio) VALUES (?,?,?,?,?,?)",
    session,
    record.table,
    identity.id,
    JSON.stringify(record.values),
    identity.guid ?? null,
    identity.audio ?? null,
  );

  if (result.rowsWritten === 0) {
    throw fail("Validation", `Duplicate ${record.table} record at line ${index + 1}.`);
  }
}

const columns = {
  config: ["id", "document"],
  episodes: ["id", "document", "audio_key"],
  podcast_revisions: ["kind", "resource_id", "revision", "document"],
  released_manifest: ["id", "document", "published_at"],
  releases: ["id", "document"],
  command_receipts: ["key", "fingerprint", "document"],
  audit_records: ["seq", "document"],
  public_assets: ["key"],
  distribution: ["provider", "document"],
} satisfies Record<typeof BackupRecord.Type.table, Array<string>>;

function stagedSummary(sql: SqlStorage, session: string, slug: string) {
  const counts = {
    config: 0,
    episodes: 0,
    podcast_revisions: 0,
    released_manifest: 0,
    releases: 0,
    command_receipts: 0,
    audit_records: 0,
    public_assets: 0,
    distribution: 0,
  };

  for (const row of sql.exec<{ kind: keyof typeof columns; n: number }>(
    "SELECT kind, COUNT(*) AS n FROM restore_entries WHERE session=? GROUP BY kind",
    session,
  )) {
    counts[row.kind] = row.n;
  }

  if (counts.config !== 1) {
    throw fail("Validation", "Backup must contain exactly one config record.");
  }

  const stored = sql
    .exec<{ body: string }>(
      "SELECT body FROM restore_entries WHERE session=? AND kind='released_manifest'",
      session,
    )
    .toArray()[0];

  const manifestRow = stored ? decodeJson(ManifestRow, stored.body, "manifest row") : null;

  const manifest = manifestRow
    ? decodeJson(ManifestSchema, manifestRow.document, "released manifest")
    : { generation: 0, show: null, episodes: {} };

  const revision = (kind: string, resource: string, version: number) =>
    sql
      .exec<{ document: string }>(
        "SELECT json_extract(body,'$.document') AS document FROM restore_entries WHERE session=? AND kind='podcast_revisions' AND id=?",
        session,
        JSON.stringify([kind, resource, version]),
      )
      .toArray()[0]?.document;

  const publicAssets = sql
    .exec<{ id: string }>(
      "SELECT id FROM restore_entries WHERE session=? AND kind='public_assets' ORDER BY rowid",
      session,
    )
    .toArray()
    .map((row) => row.id);

  return {
    counts,
    manifestRow,
    manifest,
    publicAssets,
    ...resolveReleasedContent(manifest, revision, slug),
  };
}

type Upload = { id: string; parts: number; line: number; carry: string; digest: string | null };

function activeUpload(sql: SqlStorage) {
  return sql
    .exec<Upload>("SELECT id,parts,line,carry,digest FROM restore_upload LIMIT 1")
    .toArray()[0];
}

function discardUpload(sql: SqlStorage, id: string) {
  sql.exec("DELETE FROM restore_entries WHERE session=?", id);
  sql.exec("DELETE FROM restore_upload WHERE id=?", id);
  sql.exec("DELETE FROM restore_chunks");
}

function requireSealed(sql: SqlStorage, id: string, digest: string) {
  const upload = activeUpload(sql);

  if (upload?.id !== id || upload.digest !== digest) {
    throw fail("Conflict", "The staged backup changed. Upload the backup again.");
  }
}

function appendPage(
  sql: SqlStorage,
  slug: string,
  upload: Upload,
  page: { index: number; chunk: string },
) {
  if (page.index < upload.parts) {
    const saved = sql
      .exec<{ chunk: string }>("SELECT chunk FROM restore_chunks WHERE part=?", page.index)
      .one();

    if (saved.chunk === page.chunk) {
      return { received: upload.parts };
    }

    throw fail("Conflict", "A different chunk already occupies this position.");
  }

  if (page.index !== upload.parts || upload.digest !== null) {
    throw fail("Conflict", "Expected the next consecutive chunk of an open upload.");
  }

  const lines = (upload.carry + page.chunk).split("\n");
  const carry = lines.pop() ?? "";
  let index = upload.line;

  for (const line of lines) {
    stageLine(sql, upload.id, slug, line, index++);
  }

  sql.exec("INSERT INTO restore_chunks (part,chunk) VALUES (?,?)", page.index, page.chunk);
  sql.exec(
    "UPDATE restore_upload SET parts=parts+1,line=?,carry=? WHERE id=?",
    index,
    carry,
    upload.id,
  );

  return { received: upload.parts + 1 };
}

export function stageRestore(storage: DurableObjectStorage, input: Input<"stage_restore">) {
  return storage.transactionSync(() => {
    const sql = storage.sql;
    let upload = activeUpload(sql);

    if (!input.page) {
      if (upload?.id === input.uploadId) {
        discardUpload(sql, upload.id);
      }

      return { received: 0 };
    }

    if (upload?.id !== input.uploadId) {
      if (input.page.index !== 0) {
        throw fail("Conflict", "Start a backup upload at chunk zero.");
      }

      if (upload) {
        discardUpload(sql, upload.id);
      }

      upload = { id: input.uploadId, parts: 0, line: 0, carry: "", digest: null };
      sql.exec("INSERT INTO restore_upload VALUES (?,0,0,'',NULL)", upload.id);
    }

    return appendPage(sql, input.slug, upload, input.page);
  });
}

export function sealRestore(
  storage: DurableObjectStorage,
  slug: string,
  archive: Exclude<Input<"restore_podcast">["ndjson"], string>,
) {
  return storage.transactionSync(() => {
    const sql = storage.sql;
    const upload = activeUpload(sql);

    if (upload?.id !== archive.uploadId || upload.parts !== archive.parts) {
      throw fail("Conflict", "The backup upload is incomplete or has been replaced.");
    }

    if (upload.digest === null) {
      const hash = createHash("sha256");

      for (const row of sql.exec<{ chunk: string }>(
        "SELECT chunk FROM restore_chunks ORDER BY part",
      )) {
        hash.update(row.chunk);
      }

      if (hash.digest("hex") !== archive.sha256) {
        throw fail("Validation", "Backup checksum mismatch.");
      }

      if (upload.carry) {
        stageLine(sql, upload.id, slug, upload.carry, upload.line);
      }

      sql.exec("UPDATE restore_upload SET digest=?,carry='' WHERE id=?", archive.sha256, upload.id);
    }

    requireSealed(sql, archive.uploadId, archive.sha256);

    return archive.sha256;
  });
}

function assertEmptyShow(sql: SqlStorage) {
  const tables = [
    "config",
    "episodes",
    "podcast_revisions",
    "releases",
    "command_receipts",
    "audit_records",
    "public_assets",
    "distribution",
  ];

  for (const table of tables) {
    if (sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`).one().n > 0) {
      throw fail("Conflict", "Target podcast is not empty. Restore requires an empty podcast.");
    }
  }

  const row = sql
    .exec<{ document: string; published_at: string | null }>(
      "SELECT document, published_at FROM released_manifest WHERE id=1",
    )
    .toArray()[0];

  if (!row) {
    return;
  }

  const manifest = S.decodeUnknownSync(S.fromJsonString(ManifestSchema))(row.document);

  if (
    manifest.generation > 0 ||
    manifest.show !== null ||
    Object.keys(manifest.episodes).length > 0 ||
    row.published_at !== null
  ) {
    throw fail("Conflict", "Target podcast is not empty. Restore requires an empty podcast.");
  }
}

function restoreTarget(sql: SqlStorage, digest: string) {
  const marker = sql
    .exec<{ digest: string }>("SELECT digest FROM restored_backup WHERE id=1")
    .toArray()[0];

  if (marker?.digest === digest) {
    return { kind: "written" as const };
  }

  if (marker) {
    throw fail(
      "Conflict",
      "This address already holds data from a different backup. Run the restore again with that backup.",
    );
  }

  assertEmptyShow(sql);

  return { kind: "empty" as const };
}

function writeBackupRows(sql: SqlStorage, session: string, digest: string) {
  sql.exec("INSERT INTO restored_backup (id,digest) VALUES (1,?)", digest);

  for (const [table, fields] of Object.entries(columns)) {
    const values = fields.map((field) => `json_extract(body,'$.${field}')`).join(",");
    const insert = table === "released_manifest" ? "INSERT OR REPLACE" : "INSERT";
    sql.exec(
      `${insert} INTO ${table} (${fields.join(",")}) SELECT ${values} FROM restore_entries WHERE session=? AND kind=? ORDER BY rowid`,
      session,
      table,
    );
  }
}

function verifyPublicAssets(bucket: R2Bucket, keys: ReadonlyArray<string>, lookupMs: number) {
  return Effect.gen(function* () {
    const checks = yield* Effect.forEach(
      keys,
      (key) =>
        timedR2(`Checking public ${key}`, lookupMs, () => bucket.head(key)).pipe(
          Effect.map((head) => ({ key, exists: head !== null })),
        ),
      { concurrency: 8 },
    );

    const missing = checks.filter((entry) => !entry.exists).map((entry) => entry.key);

    if (missing.length > 0) {
      return yield* Effect.fail(
        fail(
          "Precondition",
          `Copy these files from the public R2 bucket you backed up into this installation's public bucket, with the same keys, content type and cache control, then run the restore again: ${missing.join(", ")}`,
        ),
      );
    }

    return checks.map((entry) => entry.key);
  });
}

function withBackupRows<A>(
  storage: DurableObjectStorage,
  input: Input<"restore_podcast">,
  digest: string,
  use: (session: string) => A,
) {
  return storage.transactionSync(() => {
    if (!S.is(S.String)(input.ndjson)) {
      requireSealed(storage.sql, input.ndjson.uploadId, digest);

      return use(input.ndjson.uploadId);
    }

    const session = "inline:";
    const ndjson = input.ndjson;
    const lines = (ndjson.endsWith("\n") ? ndjson.slice(0, -1) : ndjson).split("\n");

    for (const [index, line] of lines.entries()) {
      stageLine(storage.sql, session, input.slug, line, index);
    }

    const result = use(session);
    storage.sql.exec("DELETE FROM restore_entries WHERE session=?", session);

    return result;
  });
}

export function restorePodcast(
  storage: DurableObjectStorage,
  env: Env,
  releases: ReleaseService,
  input: Input<"restore_podcast">,
  digest: string,
): Effect.Effect<Output<"restore_podcast">, Error> {
  return Effect.gen(function* () {
    yield* Effect.try({
      try: () => restoreTarget(storage.sql, digest),
      catch: storageError,
    });

    const parsed = yield* Effect.try({
      try: () =>
        withBackupRows(storage, input, digest, (session) =>
          stagedSummary(storage.sql, session, input.slug),
        ),
      catch: storageError,
    });

    const verifiedAssets = yield* verifyPublicAssets(
      env.PUBLIC,
      parsed.publicAssets,
      releases.limits.lookupMs,
    );

    const willRegenerateFeed = parsed.releasedShow !== null;
    const willRegeneratePage = parsed.releasedShow?.publicPages === true;

    if (!input.dryRun) {
      yield* Effect.try({
        try: () =>
          withBackupRows(storage, input, digest, (session) => {
            if (restoreTarget(storage.sql, digest).kind === "empty") {
              writeBackupRows(storage.sql, session, digest);
            }
          }),
        catch: storageError,
      });

      const ready = yield* Effect.try({
        try: () =>
          storage.sql.exec("SELECT digest FROM restored_artifacts WHERE digest=?", digest).toArray()
            .length > 0,
        catch: storageError,
      });

      if (parsed.releasedShow && !ready) {
        const at = parsed.manifestRow?.published_at ?? new Date().toISOString();
        yield* releases.publishArtifacts(
          parsed.releasedShow,
          parsed.releasedEpisodes,
          parsed.manifest,
          at,
        );
        yield* Effect.try({
          try: () => storage.sql.exec("INSERT INTO restored_artifacts (digest) VALUES (?)", digest),
          catch: storageError,
        });
      }
    }

    const summary = {
      slug: input.slug,
      counts: parsed.counts,
      verifiedAssets,
    };

    return input.dryRun
      ? {
          ...summary,
          dryRun: true as const,
          wouldRegenerateFeed: willRegenerateFeed,
          wouldRegeneratePage: willRegeneratePage,
        }
      : {
          ...summary,
          dryRun: false as const,
          feedRegenerated: willRegenerateFeed,
          pageRegenerated: willRegeneratePage,
        };
  });
}
