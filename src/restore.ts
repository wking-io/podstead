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
import type { PublishedEpisode } from "./render";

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

type ParsedBackup = {
  slug: string;
  config: typeof ConfigRow.Type;
  episodes: Array<typeof EpisodeRow.Type>;
  revisions: Array<typeof RevisionRow.Type>;
  manifestRow: typeof ManifestRow.Type | null;
  manifest: typeof ManifestSchema.Type;
  releases: Array<typeof ReleaseRow.Type>;
  receipts: Array<typeof ReceiptRow.Type>;
  audits: Array<typeof AuditRow.Type>;
  publicAssets: Array<typeof PublicAssetRow.Type>;
  distribution: Array<typeof DistributionRow.Type>;
  releasedShow: Show | null;
  releasedEpisodes: Array<PublishedEpisode>;
};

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

function addUnique(seen: Set<string>, value: string, label: string) {
  if (seen.has(value)) {
    throw fail("Validation", `Duplicate ${label} in backup: ${value}`);
  }

  seen.add(value);
}

function validateEpisodeRow(
  row: typeof EpisodeRow.Type,
  ids: Set<string>,
  guids: Set<string>,
  audioKeys: Set<string>,
) {
  const episode = decodeJson(Episode, row.document, `episode ${row.id}`);

  if (episode.id !== row.id) {
    throw fail("Validation", `Episode row id mismatch for ${row.id}.`);
  }

  if ((episode.audio?.key ?? null) !== row.audio_key) {
    throw fail("Validation", `Episode audio_key mismatch for ${row.id}.`);
  }

  addUnique(ids, row.id, "episode id");
  addUnique(guids, episode.guid, "episode guid");

  if (row.audio_key) {
    addUnique(audioKeys, row.audio_key, "episode audio_key");
  }
}

function validateRevisionRow(
  row: typeof RevisionRow.Type,
  slug: string,
  showRevisions: Map<number, Show>,
  episodeRevisions: Map<string, Episode>,
) {
  if (row.kind === "show") {
    const show = decodeShowJson(row.document, `show revision ${row.revision}`);

    if (row.resource_id !== slug || show.slug !== slug || show.revision !== row.revision) {
      throw fail("Validation", `Show revision mismatch at revision ${row.revision}.`);
    }

    if (showRevisions.has(row.revision)) {
      throw fail("Validation", `Duplicate show revision ${row.revision} in backup.`);
    }

    showRevisions.set(row.revision, show);

    return;
  }

  const episode = decodeJson(
    Episode,
    row.document,
    `episode revision ${row.resource_id}@${row.revision}`,
  );

  if (episode.id !== row.resource_id || episode.revision !== row.revision) {
    throw fail("Validation", `Episode revision mismatch for ${row.resource_id}@${row.revision}.`);
  }

  const key = `${row.resource_id}:${row.revision}`;

  if (episodeRevisions.has(key)) {
    throw fail("Validation", `Duplicate episode revision ${key} in backup.`);
  }

  episodeRevisions.set(key, episode);
}

function resolveReleasedContent(
  manifest: typeof ManifestSchema.Type,
  showRevisions: Map<number, Show>,
  episodeRevisions: Map<string, Episode>,
) {
  if (manifest.show === null) {
    return { releasedShow: null, releasedEpisodes: [] };
  }

  const releasedShow = showRevisions.get(manifest.show);

  if (!releasedShow) {
    throw fail("Validation", `Released show revision ${manifest.show} is missing from backup.`);
  }

  const releasedEpisodes = Object.entries(manifest.episodes)
    .sort(
      ([leftId, left], [rightId, right]) =>
        right.publishedAt.localeCompare(left.publishedAt) || rightId.localeCompare(leftId),
    )
    .slice(0, releasedShow.feedLimit)
    .map(([id, ref]) => {
      const episode = episodeRevisions.get(`${id}:${ref.revision}`);

      if (!episode) {
        throw fail(
          "Validation",
          `Released episode revision ${id}@${ref.revision} is missing from backup.`,
        );
      }

      if (!episode.audio) {
        throw fail("Validation", `Released episode ${id}@${ref.revision} is missing audio.`);
      }

      return { ...episode, publishAt: ref.publishedAt };
    });

  return { releasedShow, releasedEpisodes };
}

type Collector = {
  configs: Array<typeof ConfigRow.Type>;
  episodes: Array<typeof EpisodeRow.Type>;
  revisions: Array<typeof RevisionRow.Type>;
  manifests: Array<typeof ManifestRow.Type>;
  releases: Array<typeof ReleaseRow.Type>;
  receipts: Array<typeof ReceiptRow.Type>;
  audits: Array<typeof AuditRow.Type>;
  publicAssets: Array<typeof PublicAssetRow.Type>;
  distribution: Array<typeof DistributionRow.Type>;
  episodeIds: Set<string>;
  episodeGuids: Set<string>;
  audioKeys: Set<string>;
  showRevisions: Map<number, Show>;
  episodeRevisions: Map<string, Episode>;
  releaseIds: Set<string>;
  receiptKeys: Set<string>;
  auditSeqs: Set<string>;
  assetKeys: Set<string>;
  providers: Set<string>;
};

function createCollector(): Collector {
  return {
    configs: [],
    episodes: [],
    revisions: [],
    manifests: [],
    releases: [],
    receipts: [],
    audits: [],
    publicAssets: [],
    distribution: [],
    episodeIds: new Set(),
    episodeGuids: new Set(),
    audioKeys: new Set(),
    showRevisions: new Map(),
    episodeRevisions: new Map(),
    releaseIds: new Set(),
    receiptKeys: new Set(),
    auditSeqs: new Set(),
    assetKeys: new Set(),
    providers: new Set(),
  };
}

function collectRecord(record: typeof BackupRecord.Type, slug: string, state: Collector) {
  switch (record.table) {
    case "config": {
      const show = decodeShowJson(record.values.document, "config");

      if (show.slug !== slug) {
        throw fail("Validation", `Config slug "${show.slug}" does not match "${slug}".`);
      }

      state.configs.push(record.values);

      return;
    }

    case "episodes":
      validateEpisodeRow(record.values, state.episodeIds, state.episodeGuids, state.audioKeys);
      state.episodes.push(record.values);

      return;

    case "podcast_revisions":
      validateRevisionRow(record.values, slug, state.showRevisions, state.episodeRevisions);
      state.revisions.push(record.values);

      return;

    case "released_manifest":
      decodeJson(ManifestSchema, record.values.document, "released_manifest");
      state.manifests.push(record.values);

      return;

    case "releases": {
      const release = decodeJson(
        ReleaseStateSchema,
        record.values.document,
        `release ${record.values.id}`,
      );

      if (release.id !== record.values.id || release.slug !== slug) {
        throw fail("Validation", `Release row mismatch for ${record.values.id}.`);
      }

      addUnique(state.releaseIds, record.values.id, "release id");
      state.releases.push(record.values);

      return;
    }

    case "command_receipts":
      decodeJsonLoose(S.Json, record.values.document, `command receipt ${record.values.key}`);
      addUnique(state.receiptKeys, record.values.key, "command receipt");
      state.receipts.push(record.values);

      return;

    case "audit_records":
      decodeJsonLoose(S.Json, record.values.document, `audit record ${record.values.seq}`);
      addUnique(state.auditSeqs, String(record.values.seq), "audit seq");
      state.audits.push(record.values);

      return;

    case "public_assets":
      if (!record.values.key.startsWith(`media/${slug}/`)) {
        throw fail(
          "Validation",
          `Public asset key "${record.values.key}" does not belong to show "${slug}".`,
        );
      }

      addUnique(state.assetKeys, record.values.key, "public asset");
      state.publicAssets.push(record.values);

      return;

    case "distribution": {
      const dist = decodeJson(
        DistributionRecord,
        record.values.document,
        `distribution ${record.values.provider}`,
      );

      if (dist.provider !== record.values.provider) {
        throw fail("Validation", `Distribution provider mismatch for ${record.values.provider}.`);
      }

      addUnique(state.providers, record.values.provider, "distribution provider");
      state.distribution.push(record.values);

      return;
    }
  }
}

export function parseBackup(slug: string, ndjson: string): ParsedBackup {
  const normalized = ndjson.endsWith("\n") ? ndjson.slice(0, -1) : ndjson;
  const lines = normalized.split("\n");

  if (!lines.length || !lines[0]) {
    throw fail("Validation", "Backup payload is empty.");
  }

  const header = decodeJson(BackupHeader, lines[0], "backup header");

  if (header.slug !== slug) {
    throw fail(
      "Validation",
      `Backup header slug "${header.slug}" does not match target "${slug}".`,
    );
  }

  const state = createCollector();

  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];

    if (!line) {
      throw fail("Validation", `Unexpected blank line at line ${index + 1}.`);
    }

    const record = decodeJson(BackupRecord, line, `record at line ${index + 1}`);
    collectRecord(record, slug, state);
  }

  if (state.configs.length !== 1) {
    throw fail("Validation", "Backup must contain exactly one config record.");
  }

  if (state.manifests.length > 1) {
    throw fail("Validation", "Backup must contain at most one released_manifest record.");
  }

  const manifestRow = state.manifests[0] ?? null;

  const manifest = manifestRow
    ? decodeJson(ManifestSchema, manifestRow.document, "released_manifest")
    : { generation: 0, show: null, episodes: {} };

  const { releasedShow, releasedEpisodes } = resolveReleasedContent(
    manifest,
    state.showRevisions,
    state.episodeRevisions,
  );

  return {
    slug,
    config: state.configs[0],
    episodes: state.episodes,
    revisions: state.revisions,
    manifestRow,
    manifest,
    releases: state.releases,
    receipts: state.receipts,
    audits: state.audits,
    publicAssets: state.publicAssets,
    distribution: state.distribution,
    releasedShow,
    releasedEpisodes,
  };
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

function writeBackupRows(sql: SqlStorage, parsed: ParsedBackup, digest: string) {
  sql.exec("INSERT INTO restored_backup (id, digest) VALUES (1, ?)", digest);
  sql.exec(
    "INSERT INTO config (id, document) VALUES (?, ?)",
    parsed.config.id,
    parsed.config.document,
  );

  for (const row of parsed.episodes) {
    sql.exec(
      "INSERT INTO episodes (id, document, audio_key) VALUES (?, ?, ?)",
      row.id,
      row.document,
      row.audio_key,
    );
  }

  for (const row of parsed.revisions) {
    sql.exec(
      "INSERT INTO podcast_revisions (kind, resource_id, revision, document) VALUES (?, ?, ?, ?)",
      row.kind,
      row.resource_id,
      row.revision,
      row.document,
    );
  }

  if (parsed.manifestRow) {
    sql.exec(
      "INSERT INTO released_manifest (id, document, published_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET document=excluded.document, published_at=excluded.published_at",
      parsed.manifestRow.id,
      parsed.manifestRow.document,
      parsed.manifestRow.published_at,
    );
  }

  for (const row of parsed.releases) {
    sql.exec("INSERT INTO releases (id, document) VALUES (?, ?)", row.id, row.document);
  }

  for (const row of parsed.receipts) {
    sql.exec(
      "INSERT INTO command_receipts (key, fingerprint, document) VALUES (?, ?, ?)",
      row.key,
      row.fingerprint,
      row.document,
    );
  }

  for (const row of parsed.audits) {
    sql.exec("INSERT INTO audit_records (seq, document) VALUES (?, ?)", row.seq, row.document);
  }

  for (const row of parsed.publicAssets) {
    sql.exec("INSERT INTO public_assets (key) VALUES (?)", row.key);
  }

  for (const row of parsed.distribution) {
    sql.exec(
      "INSERT INTO distribution (provider, document) VALUES (?, ?)",
      row.provider,
      row.document,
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
      try: () => parseBackup(input.slug, input.ndjson),
      catch: storageError,
    });

    const verifiedAssets = yield* verifyPublicAssets(
      env.PUBLIC,
      parsed.publicAssets.map((row) => row.key),
      releases.limits.lookupMs,
    );

    const willRegenerateFeed = parsed.releasedShow !== null;
    const willRegeneratePage = parsed.releasedShow?.publicPages === true;

    if (!input.dryRun) {
      yield* Effect.try({
        try: () =>
          storage.transactionSync(() => {
            if (restoreTarget(storage.sql, digest).kind === "empty") {
              writeBackupRows(storage.sql, parsed, digest);
            }
          }),
        catch: storageError,
      });

      if (parsed.releasedShow) {
        const at = parsed.manifestRow?.published_at ?? new Date().toISOString();
        yield* releases.publishArtifacts(
          parsed.releasedShow,
          parsed.releasedEpisodes,
          parsed.manifest,
          at,
        );
      }
    }

    const summary = {
      slug: input.slug,
      counts: {
        config: 1,
        episodes: parsed.episodes.length,
        podcast_revisions: parsed.revisions.length,
        released_manifest: parsed.manifestRow ? 1 : 0,
        releases: parsed.releases.length,
        command_receipts: parsed.receipts.length,
        audit_records: parsed.audits.length,
        public_assets: parsed.publicAssets.length,
        distribution: parsed.distribution.length,
      },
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
