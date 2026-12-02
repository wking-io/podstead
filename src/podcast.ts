import { integrationError } from "./errors";
import { rpcAsync, rpcSync } from "./rpc";
import { Effect, Exit, Schema } from "effect";
import {
  operations,
  decodeCommand,
  Show as ShowContract,
  Episode as EpisodeContract,
  Asset,
  DistributionRecord as DistributionRecordSchema,
  ShowInput,
  EpisodeInput,
  DomainError,
  fail,
} from "@podstead/contracts";
import type { Command, Actor, Operation, Input, Manifest } from "@podstead/contracts";
import { authorize } from "@podstead/core";
import type { PendingRelease } from "@podstead/core";
import { ReleaseService } from "./release-service";
import { GrantStore } from "./grants";
import { FeedbackStore } from "./feedback";
import { tokenHash } from "./grants";
import { startUpload } from "./uploads";
import { TransferRecord, beginTransfer, finishTransfer, transferState } from "./transfer-state";
import type { Transfer, TransferOperation, TransferEvent } from "./transfer-state";

export type { Transfer } from "./transfer-state";

import { fingerprint } from "@podstead/core";
import { migrateRevisionHistory, recordRevision } from "@podstead/worker/storage/revisions";
import { DurableObject } from "cloudflare:workers";
import { agentMetadataSchema, episodeSchema, publicKey, readiness } from "./model";
import type { Episode, Publication, Show } from "./model";
import {
  checkDistribution,
  checkPodcastIndex,
  distributionUpdateSchema,
  emptyDistribution,
  podcastIndexCredentials,
  providerSchema,
  providers,
  submitToPodcastIndex,
  validListingUrl,
} from "./distribution";
import type { DistributionRecord, Provider } from "./distribution";
import { transitionDistribution } from "./distribution-state";

type DocumentRow = {
  document: string;
};

const createReceipt = Schema.Struct({ result: Schema.NullOr(Schema.String) });

function creationState(document: string) {
  const { result } = Schema.decodeUnknownSync(createReceipt)(JSON.parse(document));

  return result === null ? { kind: "initializing" as const } : { kind: "ready" as const, result };
}

export class Directory extends DurableObject<Env> {
  private grants: GrantStore;
  private feedback: FeedbackStore;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS shows (slug TEXT PRIMARY KEY, createdAt TEXT NOT NULL)",
    );
    this.grants = new GrantStore(ctx.storage.sql);
    this.feedback = new FeedbackStore(ctx.storage);
  }
  feedbackContext(input: Input<"open_view">, actor: Actor) {
    return rpcAsync(
      Effect.gen({ self: this }, function* () {
        const result = yield* Effect.try({
          try: () =>
            this.ctx.storage.transactionSync(() => this.feedback.context(input, actor, this.env)),
          catch: integrationError,
        });

        if (result.contextId) {
          yield* this.feedback.scheduleCleanup();
        }

        return result;
      }),
    );
  }
  prepareFeedback(input: Input<"prepare_ui_feedback">, actor: Actor) {
    return rpcAsync(
      Effect.gen({ self: this }, function* () {
        const result = yield* Effect.try({
          try: () =>
            this.ctx.storage.transactionSync(() => this.feedback.prepare(input, actor, this.env)),
          catch: integrationError,
        });

        yield* this.feedback.scheduleCleanup();

        return result;
      }),
    );
  }
  reviewFeedback(
    operation: "list_ui_feedback" | "delete_ui_feedback",
    input: Input<typeof operation>,
    actor: Actor,
  ) {
    return rpcSync(() => {
      if (actor.kind !== "owner") {
        throw fail("Forbidden", "Only the owner can manage local feedback drafts.");
      }

      if (operation === "list_ui_feedback") {
        return this.feedback.list(
          Schema.decodeUnknownSync(operations.list_ui_feedback.input)(input).after,
          this.env,
        );
      }

      return this.feedback.remove(
        Schema.decodeUnknownSync(operations.delete_ui_feedback.input)(input).id,
      );
    });
  }
  alarm() {
    return Effect.runPromise(
      Effect.gen({ self: this }, function* () {
        yield* this.feedback.alarm();
      }),
    );
  }
  actor(token: string) {
    return this.grants.actor(token);
  }
  principal(id: string) {
    return this.grants.principal(id);
  }
  listGrants() {
    return this.grants.list();
  }
  createGrant(input: Input<"create_grant">, actor: string) {
    return rpcSync(() => this.ctx.storage.transactionSync(() => this.grants.create(input, actor)));
  }
  revokeGrant(input: Input<"revoke_grant">, actor: string) {
    return rpcSync(() => this.ctx.storage.transactionSync(() => this.grants.revoke(input, actor)));
  }
  claimCreate(input: Input<"create_podcast">, actor: Actor) {
    return this.ctx.storage.transactionSync(() => {
      authorize(actor, "podcasts:create", input.slug, Date.now());
      const key = fingerprint([actor.id, "create_podcast", input.slug, input.idempotencyKey]);

      const previous = this.ctx.storage.sql
        .exec<{
          fingerprint: string;
          document: string;
        }>("SELECT fingerprint,document FROM installation_receipts WHERE key=?", key)
        .toArray()[0];

      if (previous) {
        if (previous.fingerprint !== fingerprint(input)) {
          return {
            kind: "conflict" as const,
            message: "Idempotency key reused with different input.",
          };
        }

        return creationState(previous.document);
      }

      if (this.exists(input.slug)) {
        return {
          kind: "conflict" as const,
          message: "A podcast with this address already exists.",
        };
      }

      this.create(input.slug);

      if (actor.kind === "agent") {
        this.grants.grantCreatedShow(actor.id, input.slug);
      }

      this.ctx.storage.sql.exec(
        "INSERT INTO installation_receipts VALUES (?, ?, ?)",
        key,
        fingerprint(input),
        JSON.stringify({ result: null }),
      );

      return { kind: "initializing" as const };
    });
  }
  completeCreate(input: Input<"create_podcast">, actor: Actor, result: string): string {
    return this.ctx.storage.transactionSync(() => {
      authorize(actor, "podcasts:create", input.slug, Date.now());
      const key = fingerprint([actor.id, "create_podcast", input.slug, input.idempotencyKey]);

      const prior = this.ctx.storage.sql
        .exec<{
          document: string;
        }>("SELECT document FROM installation_receipts WHERE key=?", key)
        .one();

      const saved = creationState(prior.document);

      if (saved.kind === "ready") {
        return saved.result;
      }

      this.ctx.storage.sql.exec(
        "UPDATE installation_receipts SET document=? WHERE key=?",
        JSON.stringify({ result }),
        key,
      );

      return result;
    });
  }
  create(slug: string) {
    if (this.exists(slug)) {
      throw new Error("409:A podcast with this address already exists.");
    }

    const createdAt = new Date().toISOString();
    this.ctx.storage.sql.exec("INSERT INTO shows VALUES (?, ?)", slug, createdAt);

    return { slug, createdAt };
  }
  exists(slug: string) {
    return (
      this.ctx.storage.sql.exec("SELECT slug FROM shows WHERE slug = ?", slug).toArray().length > 0
    );
  }
  list(after = "") {
    const rows = this.ctx.storage.sql
      .exec<{
        slug: string;
        createdAt: string;
      }>("SELECT * FROM shows WHERE slug > ? ORDER BY slug LIMIT 51", after)
      .toArray();

    const items = rows.slice(0, 50);

    return {
      items,
      next: rows.length > 50 ? (items.at(-1)?.slug ?? null) : null,
      total: this.ctx.storage.sql
        .exec<{
          n: number;
        }>("SELECT COUNT(*) AS n FROM shows")
        .one().n,
    };
  }
}

const compatibilityOwner: Actor = { id: "owner", kind: "owner", source: "legacy", grants: [] };

export class Podcast extends DurableObject<Env> {
  private releases: ReleaseService;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY CHECK(id=1), document TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS episodes (id TEXT PRIMARY KEY, document TEXT NOT NULL, status TEXT NOT NULL, publish_at TEXT, audio_key TEXT UNIQUE);
      CREATE INDEX IF NOT EXISTS episodes_publication ON episodes(status, publish_at DESC);
      CREATE TABLE IF NOT EXISTS publication (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 0, publishedRevision INTEGER NOT NULL DEFAULT -1, lastPublishedAt TEXT, error TEXT);
      CREATE TABLE IF NOT EXISTS public_assets (key TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS agent_uploads (key TEXT PRIMARY KEY, upload_id TEXT NOT NULL, episode_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS distribution (provider TEXT PRIMARY KEY, document TEXT NOT NULL);
      INSERT OR IGNORE INTO publication (id) VALUES (1);
    `);
    ctx.storage.transactionSync(() => migrateRevisionHistory(ctx.storage.sql));
    this.releases = new ReleaseService(ctx.storage, env);
  }
  initialize(slug: string, title = slug, publicPages = true) {
    const document = JSON.stringify({
      ...Schema.decodeUnknownSync(ShowInput)({ title, publicPages }),
      slug,
      revision: 1,
    });

    const sql = this.ctx.storage.sql;
    this.ctx.storage.transactionSync(() => {
      const inserted = sql.exec(
        "INSERT OR IGNORE INTO config VALUES (1, ?) RETURNING id",
        document,
      );

      if (inserted.toArray().length) {
        recordRevision(sql, "show", slug, 1, document);
      }
    });
  }
  private show(): Show {
    return Schema.decodeUnknownSync(ShowContract)(
      JSON.parse(
        this.ctx.storage.sql.exec<DocumentRow>("SELECT document FROM config WHERE id=1").one()
          .document,
      ),
    );
  }
  private publication(
    pending: ReadonlyArray<PendingRelease> = this.releases.pending(),
  ): Publication {
    const value = this.ctx.storage.sql
      .exec<Publication & Record<string, SqlStorageValue>>(
        "SELECT revision, publishedRevision, lastPublishedAt, error FROM publication WHERE id=1",
      )
      .one();

    return { ...value, error: pending.find((r) => r.error)?.error ?? null };
  }
  private episode(id: string): Episode | null {
    const item = this.releases.store.tx.episode(id);

    if (!item) {
      return null;
    }

    return this.episodeView(
      item,
      this.releases.store.tx.manifest().episodes[id],
      this.releases.pending().find((r) => r.episodeId === id),
    );
  }
  private episodeView(
    item: typeof EpisodeContract.Type,
    ref: Manifest["episodes"][string] | undefined,
    pending: PendingRelease | undefined,
  ): Episode {
    return {
      ...item,
      source: this.episodeSource(item.id),
      approvedAt: this.releases.store.firstAcceptance(item.id),
      status:
        pending?.status === "scheduled" ? "scheduled" : ref || pending ? "published" : "draft",
      publishAt: pending?.at ?? ref?.publishedAt ?? null,
    };
  }
  private episodeSource(id: string) {
    const first = this.ctx.storage.sql
      .exec<{
        source: SqlStorageValue;
      }>(
        "SELECT json_extract(document,'$.source') AS source FROM audit_records WHERE json_extract(document,'$.resource')=? AND json_extract(document,'$.operation')='save_episode' ORDER BY seq LIMIT 1",
        id,
      )
      .toArray()[0];

    return first?.source === "legacy-mcp" ? ("agent" as const) : ("studio" as const);
  }
  getEpisode(id: string) {
    const episode = this.episode(id);

    if (!episode) {
      throw new Error("404:Episode not found.");
    }

    return episode;
  }
  registerAgentUpload(key: string, uploadId: string) {
    this.ctx.storage.sql.exec(
      "INSERT INTO agent_uploads VALUES (?, ?, ?)",
      key,
      uploadId,
      crypto.randomUUID(),
    );
  }
  checkAgentUpload(key: string, uploadId: string) {
    const row = this.ctx.storage.sql
      .exec<{
        episode_id: string;
      }>("SELECT episode_id FROM agent_uploads WHERE key=? AND upload_id=?", key, uploadId)
      .toArray()[0];

    if (!row) {
      throw new Error("403:This is not an agent upload.");
    }

    return row.episode_id;
  }
  submitAgentDraft(key: string, uploadId: string, metadata: Schema.Json) {
    return Effect.runPromise(this.submitAgentDraftEffect(key, uploadId, metadata));
  }
  private submitAgentDraftEffect(key: string, uploadId: string, metadata: Schema.Json) {
    return Effect.gen({ self: this }, function* () {
      const data = yield* Schema.decodeUnknownEffect(agentMetadataSchema)(metadata, {
        onExcessProperty: "error",
      });

      const id = yield* Effect.try({
        try: () => this.checkAgentUpload(key, uploadId),
        catch: integrationError,
      });

      const previous = yield* Effect.try({ try: () => this.episode(id), catch: integrationError });

      if (previous) {
        return previous;
      }

      const object = yield* Effect.tryPromise({
        try: () => this.env.PRIVATE.head(key),
        catch: integrationError,
      });

      if (!object || object.size !== Number(object.customMetadata?.bytes)) {
        return yield* Effect.fail(
          new Error("400:Complete the audio upload before submitting a draft."),
        );
      }

      const audio = yield* Schema.decodeUnknownEffect(Asset)({
        key,
        bytes: object.size,
        type: object.httpMetadata?.contentType,
      });

      return yield* this.persistEpisode(
        id,
        { ...data, audio, status: "draft", publishAt: null },
        0,
        "agent",
      ).pipe(
        Effect.catch((error) =>
          Effect.gen({ self: this }, function* () {
            const saved = yield* Effect.try({
              try: () => this.episode(id),
              catch: integrationError,
            });

            return saved ?? (yield* Effect.fail(error));
          }),
        ),
      );
    });
  }
  snapshot(after = "") {
    const rows = this.ctx.storage.sql
      .exec<
        DocumentRow & {
          id: string;
        }
      >("SELECT id, document FROM episodes WHERE id > ? ORDER BY id LIMIT 51", after)
      .toArray();

    const manifest = this.releases.store.tx.manifest();
    const pending = this.releases.pending();
    const pendingByEpisode = new Map<string, PendingRelease>();

    for (const release of pending) {
      if (release.episodeId && !pendingByEpisode.has(release.episodeId)) {
        pendingByEpisode.set(release.episodeId, release);
      }
    }

    const items = rows
      .slice(0, 50)
      .map((row) =>
        this.episodeView(
          Schema.decodeUnknownSync(EpisodeContract)(JSON.parse(row.document)),
          manifest.episodes[row.id],
          pendingByEpisode.get(row.id),
        ),
      );

    const stats = {
      total: this.ctx.storage.sql
        .exec<{
          n: number;
        }>("SELECT COUNT(*) AS n FROM episodes")
        .one().n,
      live: Object.keys(manifest.episodes).length,
      scheduled: pending.filter((r) => r.status === "scheduled").length,
    };

    const show = this.show();

    return {
      show,
      episodes: items,
      next: rows.length > 50 ? (items.at(-1)?.id ?? null) : null,
      stats,
      publication: this.publication(pending),
      readiness: readiness(show),
      publicBaseUrl: this.env.PUBLIC_BASE_URL,
      distribution: this.distributionRecords(),
    };
  }
  private distributionRecord(provider: Provider): DistributionRecord {
    const row = this.ctx.storage.sql
      .exec<DocumentRow>("SELECT document FROM distribution WHERE provider=?", provider)
      .toArray()[0];

    return row
      ? Schema.decodeUnknownSync(DistributionRecordSchema)(JSON.parse(row.document))
      : emptyDistribution(provider);
  }
  private distributionRecords() {
    return providerSchema.literals.map((provider) => this.distributionRecord(provider));
  }
  private storeDistribution(record: DistributionRecord) {
    this.ctx.storage.sql.exec(
      "INSERT INTO distribution VALUES (?, ?) ON CONFLICT(provider) DO UPDATE SET document=excluded.document",
      record.provider,
      JSON.stringify(record),
    );

    return record;
  }
  private latestPublished() {
    const [entry] = Object.entries(this.releases.store.tx.manifest().episodes).sort(
      (a, b) => b[1].publishedAt.localeCompare(a[1].publishedAt) || b[0].localeCompare(a[0]),
    );

    if (!entry) {
      return null;
    }

    const [id, ref] = entry;
    const episode = this.releases.store.tx.revision("episode", id, ref.revision);

    return episode
      ? { ...episode, status: "published" as const, publishAt: ref.publishedAt }
      : null;
  }
  distributionSnapshot() {
    return Effect.runPromise(this.distributionSnapshotEffect());
  }
  private distributionSnapshotEffect() {
    return Effect.gen({ self: this }, function* () {
      yield* this.releases.migrate();

      const manifest = yield* Effect.try({
        try: () => this.releases.store.tx.manifest(),
        catch: integrationError,
      });

      const show = yield* Effect.try({
        try: () =>
          manifest.show
            ? this.releases.store.tx.revision("show", this.show().slug, manifest.show)
            : this.show(),
        catch: integrationError,
      });

      if (!show) {
        return yield* Effect.fail(fail("Storage", "Released show revision is missing."));
      }

      const publication = yield* Effect.try({
        try: () => this.publication(),
        catch: integrationError,
      });

      const report = yield* checkDistribution(
        this.env,
        show,
        publication,
        yield* Effect.try({ try: () => this.latestPublished(), catch: integrationError }),
      );

      if (
        publication.revision !==
        (yield* Effect.try({ try: () => this.publication(), catch: integrationError })).revision
      ) {
        return yield* Effect.fail(
          new Error("409:Podcast changed during the readiness check. Refresh and try again."),
        );
      }

      return {
        ...report,
        title: show.title,
        ownerEmail: show.email,
        providers: providers(report.feedUrl, !!podcastIndexCredentials(this.env)).map(
          (provider) => ({
            ...provider,
            record: this.distributionRecord(provider.id),
          }),
        ),
      };
    });
  }
  saveDistribution(providerInput: string, input: Schema.Json, expectedRevision: number) {
    const provider = Schema.decodeUnknownSync(providerSchema)(providerInput);

    const data = Schema.decodeUnknownSync(distributionUpdateSchema)(input, {
      onExcessProperty: "error",
    });

    if (!validListingUrl(provider, data.listingUrl)) {
      throw new Error("400:Use this directory's HTTPS podcast listening link.");
    }

    if (data.status === "listed" && !data.listingUrl) {
      throw new Error("400:Add the listening link before marking the show as listed.");
    }

    const previous = this.distributionRecord(provider);
    const feedUrl = `${this.env.PUBLIC_BASE_URL.replace(/\/$/, "")}/shows/${this.show().slug}/feed.xml`;

    return this.storeDistribution(
      transitionDistribution(
        previous,
        {
          kind: "save",
          input: data,
          revision: expectedRevision,
          feedUrl,
        },
        Date.now(),
      ),
    );
  }
  runDistributionAction(
    providerInput: string,
    action: "submit" | "check",
    expectedRevision: number,
    receipt?: {
      key: string;
      hash: string;
    },
  ) {
    return Effect.runPromise(
      this.runDistributionActionEffect(providerInput, action, expectedRevision, receipt),
    );
  }
  private runDistributionActionEffect(
    providerInput: string,
    action: "submit" | "check",
    expectedRevision: number,
    receipt?: {
      key: string;
      hash: string;
    },
  ) {
    return Effect.gen({ self: this }, function* () {
      const provider = yield* Effect.try({
        try: () => Schema.decodeUnknownSync(providerSchema)(providerInput),
        catch: integrationError,
      });

      if (provider !== "podcast_index") {
        return yield* Effect.fail(
          new Error("400:This directory requires the owner's guided submission flow."),
        );
      }

      if (!podcastIndexCredentials(this.env)) {
        return yield* Effect.fail(
          new Error("400:Configure Podcast Index credentials first. See docs/distribution.md."),
        );
      }

      const report = yield* this.distributionSnapshotEffect();

      if (action === "submit" && !report.ready) {
        return yield* Effect.fail(
          new Error("400:Complete the feed readiness checks before submitting."),
        );
      }

      const previous = yield* Effect.try({
        try: () => this.distributionRecord(provider),
        catch: integrationError,
      });

      const next = yield* Effect.try({
        try: () =>
          transitionDistribution(
            previous,
            {
              kind: "request",
              revision: expectedRevision,
              action,
              feedUrl: report.feedUrl,
            },
            Date.now(),
          ),
        catch: integrationError,
      });

      if (next === previous) {
        return yield* Effect.try({
          try: () => this.rememberDistribution(previous, receipt),
          catch: integrationError,
        });
      }

      const pending = yield* Effect.try({
        try: () => this.persistDistribution(next, receipt),
        catch: integrationError,
      });

      return yield* this.requestDistribution(action, pending, receipt);
    });
  }
  private rememberDistribution(
    record: DistributionRecord,
    receipt?: {
      key: string;
      hash: string;
    },
  ) {
    if (receipt) {
      this.ctx.storage.sql.exec(
        "INSERT INTO command_receipts VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET document=excluded.document",
        receipt.key,
        receipt.hash,
        JSON.stringify(record),
      );
    }

    return record;
  }
  private persistDistribution(
    record: DistributionRecord,
    receipt?: {
      key: string;
      hash: string;
    },
  ) {
    return this.ctx.storage.transactionSync(() =>
      this.rememberDistribution(this.storeDistribution(record), receipt),
    );
  }
  private requestDistribution(
    action: "submit" | "check",
    pending: DistributionRecord,
    receipt?: {
      key: string;
      hash: string;
    },
  ) {
    const request: Effect.Effect<Pick<DistributionRecord, "status" | "listingUrl"> | null, Error> =
      action === "submit"
        ? submitToPodcastIndex(this.env, pending.feedUrl)
        : checkPodcastIndex(this.env, pending.feedUrl);

    return request.pipe(
      Effect.matchEffect({
        onSuccess: (result) =>
          Effect.try({
            try: () =>
              this.persistDistribution(
                transitionDistribution(
                  this.distributionRecord(pending.provider),
                  {
                    kind: "received",
                    revision: pending.revision,
                    action,
                    result,
                  },
                  Date.now(),
                ),
                receipt,
              ),
            catch: integrationError,
          }),
        onFailure: (error) =>
          Effect.try({
            try: () => {
              const message = /^(?:400|502):(.+)$/.exec(error.message)?.[1];

              return this.persistDistribution(
                transitionDistribution(
                  this.distributionRecord(pending.provider),
                  {
                    kind: "failed",
                    revision: pending.revision,
                    action,
                    message:
                      message ||
                      "The directory request could not be confirmed. Check listing before retrying.",
                  },
                  Date.now(),
                ),
                receipt,
              );
            },
            catch: integrationError,
          }),
      }),
    );
  }
  saveShow(input: Schema.Json, expectedRevision: number) {
    return rpcAsync(this.saveShowImpl(input, expectedRevision));
  }
  private saveShowImpl(input: Schema.Json, expectedRevision: number) {
    return Effect.gen({ self: this }, function* () {
      yield* this.releases.migrate();

      const show = yield* Effect.gen({ self: this }, function* () {
        const input_2 = yield* Effect.try({
          try: () => this.releases.store.tx.show(),
          catch: integrationError,
        });

        const input_3 = yield* Effect.try({
          try: () => Schema.decodeUnknownSync(Schema.JsonObject)(input),
          catch: integrationError,
        });

        return yield* Effect.try({
          try: () =>
            Schema.decodeUnknownSync(ShowInput)({
              ...input_2,
              ...input_3,
            }),
          catch: integrationError,
        });
      });

      yield* this.releases.saveShow(
        {
          slug: (yield* Effect.try({ try: () => this.show(), catch: integrationError })).slug,
          show,
          revision: expectedRevision,
          idempotencyKey: crypto.randomUUID(),
        },
        compatibilityOwner,
      );

      return yield* Effect.try({ try: () => this.snapshot(), catch: integrationError });
    });
  }
  saveEpisode(id: string, input: Schema.Json, expectedRevision: number) {
    return Effect.runPromise(
      this.persistEpisode(id, input, expectedRevision, "studio").pipe(
        Effect.mapError((error) =>
          error instanceof DomainError
            ? new Error(
                `${{ Validation: 400, Forbidden: 403, NotFound: 404, Conflict: 409, Precondition: 412, Storage: 503, Transport: 502 }[error.code]}:${error.message}`,
                { cause: error },
              )
            : error,
        ),
      ),
    );
  }
  private ensureSchedulingShow(data: typeof episodeSchema.Type, source: "studio" | "agent") {
    if (
      source === "studio" &&
      data.status === "scheduled" &&
      !this.releases.store.tx.manifest().show
    ) {
      throw fail(
        "Precondition",
        "Release show settings before scheduling the first episode. Open the show setup task.",
      );
    }
  }
  private persistEpisode(
    id: string,
    input: Schema.Json,
    expectedRevision: number,
    source: "studio" | "agent",
  ) {
    return Effect.gen({ self: this }, function* () {
      yield* this.releases.migrate();

      const data = yield* Effect.try({
        try: () => Schema.decodeUnknownSync(episodeSchema)(input),
        catch: integrationError,
      });

      const previous = yield* Effect.try({ try: () => this.episode(id), catch: integrationError });
      yield* Effect.try({
        try: () => this.ensureSchedulingShow(data, source),
        catch: integrationError,
      });

      const actor: Actor =
        source === "agent"
          ? {
              id: "legacy-agent",
              kind: "agent",
              source: "legacy-mcp",
              grants: [
                {
                  id: "legacy",
                  principal: "legacy-agent",
                  shows: [
                    (yield* Effect.try({ try: () => this.show(), catch: integrationError })).slug,
                  ],
                  capabilities: ["drafts:write"],
                  expiresAt: null,
                  revokedAt: null,
                },
              ],
            }
          : compatibilityOwner;

      const saved = yield* this.releases.saveEpisode(
        {
          slug: (yield* Effect.try({ try: () => this.show(), catch: integrationError })).slug,
          id,
          revision: expectedRevision,
          episode: yield* Effect.gen({ self: this }, function* () {
            const input_4 = yield* Effect.try({
              try: () => this.releases.store.tx.episode(id),
              catch: integrationError,
            });

            const input_5 = yield* Effect.try({
              try: () => Schema.decodeUnknownSync(Schema.JsonObject)(input),
              catch: integrationError,
            });

            return yield* Effect.try({
              try: () =>
                Schema.decodeUnknownSync(EpisodeInput)({
                  ...input_4,
                  ...input_5,
                }),
              catch: integrationError,
            });
          }),
          carryMarkers: false,
          idempotencyKey: crypto.randomUUID(),
        },
        actor,
      );

      if (
        source === "studio" &&
        data.status !== "draft" &&
        (!previous || data.status !== previous.status)
      ) {
        yield* this.releaseCompatibilityEpisode(id, saved.revision, data);
      }

      if (
        source === "studio" &&
        data.status === "draft" &&
        previous &&
        previous.status !== "draft"
      ) {
        yield* this.withdrawCompatibilityEpisode(id);
      }

      return {
        ...(yield* Effect.try({ try: () => this.getEpisode(id), catch: integrationError })),
        source,
        approvedAt:
          source === "studio" && data.status !== "draft" ? new Date().toISOString() : null,
      };
    });
  }
  private releaseCompatibilityEpisode(
    id: string,
    revision: number,
    data: typeof episodeSchema.Type,
  ) {
    return Effect.gen({ self: this }, function* () {
      const tx = this.releases.store.tx;
      const manifest = tx.manifest();

      const release = yield* this.releases.prepare(
        {
          slug: (yield* Effect.try({ try: () => this.show(), catch: integrationError })).slug,
          episodeId: id,
          episodeRevision: revision,
          showRevision: manifest.show
            ? null
            : (yield* Effect.try({ try: () => this.show(), catch: integrationError })).revision,
          expectedShow: manifest.show,
          expectedEpisode: manifest.episodes[id]?.revision ?? null,
          withdraw: false,
          idempotencyKey: crypto.randomUUID(),
        },
        compatibilityOwner,
      );

      const input = {
        slug: (yield* Effect.try({ try: () => this.show(), catch: integrationError })).slug,
        releaseId: release.id,
        idempotencyKey: crypto.randomUUID(),
      };

      if (data.status === "scheduled" && !data.publishAt) {
        return yield* Effect.fail(
          fail("Validation", "A scheduled episode needs a publication time."),
        );
      }

      const accepted =
        data.status === "scheduled" && data.publishAt
          ? { kind: "schedule" as const, input: { ...input, at: data.publishAt } }
          : { kind: "publish" as const, input };

      yield* this.releases.accept(accepted, compatibilityOwner);
    });
  }
  private withdrawCompatibilityEpisode(id: string) {
    return Effect.gen({ self: this }, function* () {
      const tx = this.releases.store.tx;
      const manifest = tx.manifest();

      for (const pending of tx
        .pendingReleases()
        .filter((r) => r.episodeId === id && ["queued", "scheduled"].includes(r.status))) {
        yield* this.releases.cancel(
          {
            slug: (yield* Effect.try({ try: () => this.show(), catch: integrationError })).slug,
            releaseId: pending.id,
            idempotencyKey: crypto.randomUUID(),
          },
          compatibilityOwner,
        );
      }

      const ref = manifest.episodes[id];

      if (ref) {
        const release = yield* this.releases.prepare(
          {
            slug: (yield* Effect.try({ try: () => this.show(), catch: integrationError })).slug,
            episodeId: id,
            episodeRevision: ref.revision,
            showRevision: null,
            expectedShow: manifest.show,
            expectedEpisode: ref.revision,
            withdraw: true,
            idempotencyKey: crypto.randomUUID(),
          },
          compatibilityOwner,
        );

        yield* this.releases.accept(
          {
            kind: "publish",
            input: {
              slug: (yield* Effect.try({ try: () => this.show(), catch: integrationError })).slug,
              releaseId: release.id,
              idempotencyKey: crypto.randomUUID(),
            },
          },
          compatibilityOwner,
        );
      }
    });
  }
  republish() {
    return Effect.runPromise(this.republishEffect());
  }
  private republishEffect() {
    return Effect.gen({ self: this }, function* () {
      const manifest = yield* Effect.try({
        try: () => this.releases.store.tx.manifest(),
        catch: integrationError,
      });

      if (!manifest.show) {
        return yield* Effect.fail(new Error("409:Publish an explicit show release first."));
      }

      const release = yield* this.releases.prepare(
        {
          slug: (yield* Effect.try({ try: () => this.show(), catch: integrationError })).slug,
          showRevision: manifest.show,
          episodeId: null,
          episodeRevision: null,
          expectedShow: manifest.show,
          expectedEpisode: null,
          withdraw: false,
          idempotencyKey: crypto.randomUUID(),
        },
        compatibilityOwner,
      );

      yield* this.releases.accept(
        {
          kind: "publish",
          input: {
            slug: (yield* Effect.try({ try: () => this.show(), catch: integrationError })).slug,
            releaseId: release.id,
            idempotencyKey: crypto.randomUUID(),
          },
        },
        compatibilityOwner,
      );

      return { queued: true, releaseId: release.id };
    });
  }
  command(operation: Operation, input: Schema.Json, actor: Actor) {
    return Effect.runPromise(
      Effect.gen({ self: this }, function* () {
        const command = yield* Effect.try({
          try: () => {
            const decoded = decodeCommand(operation, input);
            const scope = "slug" in decoded.input ? decoded.input.slug : this.show().slug;
            authorize(actor, operations[operation].capability, scope, Date.now());

            return decoded;
          },
          catch: integrationError,
        });

        if (operation !== "export_metadata") {
          yield* this.releases.migrate();
        }

        const value = yield* this.applyCommand(command, actor);

        return yield* Schema.decodeUnknownEffect(Schema.Json)(value);
      }).pipe(
        Effect.match({
          onSuccess: (value) => ({ ok: true as const, value }),
          onFailure: commandFailure,
        }),
      ),
    );
  }
  private applyCommand(command: Command, actor: Actor) {
    return Effect.gen({ self: this }, function* () {
      switch (command.operation) {
        case "export_metadata":
          return yield* Effect.try({
            try: () => this.exportMetadata(command.input),
            catch: integrationError,
          });
        case "save_podcast":
          return yield* this.releases.saveShow(command.input, actor);
        case "save_episode":
          return yield* this.releases.saveEpisode(command.input, actor);
        case "import_episode":
          return yield* this.releases.importEpisode(command.input, actor);
        case "prepare_release":
          return yield* this.releases.prepare(command.input, actor);
        case "publish_release":
          return yield* this.releases.accept({ kind: "publish", input: command.input }, actor);
        case "schedule_release":
          return yield* this.releases.accept({ kind: "schedule", input: command.input }, actor);
        case "cancel_release":
          return yield* this.releases.cancel(command.input, actor);
        case "get_podcast":
          return yield* Effect.try({
            try: () => this.podcastDetails(command.input),
            catch: integrationError,
          });
        case "get_episode":
          return yield* Effect.try({
            try: () => this.releases.episode(command.input.id),
            catch: integrationError,
          });
        case "get_revision":
          return yield* Effect.try({
            try: () => this.releases.revision(command.input),
            catch: integrationError,
          });
        case "validate":
          return yield* Effect.try({
            try: () => this.releases.validate(command.input),
            catch: integrationError,
          });
        case "get_release":
          return yield* Effect.try({
            try: () => this.releases.get(command.input.releaseId),
            catch: integrationError,
          });
        case "list_releases":
          return yield* Effect.try({
            try: () => this.releases.list(command.input.after),
            catch: integrationError,
          });
        case "retry_release":
          return yield* this.releases.retry(command.input, actor);
        case "get_distribution":
          return yield* this.distributionSnapshotEffect();
        case "save_distribution":
          return yield* Effect.try({
            try: () => this.saveDistributionCommand(command.input, actor),
            catch: integrationError,
          });
        case "distribution_action":
          return yield* this.distributionAction(command.input, actor);
        default:
          return yield* Effect.fail(fail("Validation", "Unsupported podcast operation."));
      }
    });
  }
  private exportMetadata(d: Input<"export_metadata">) {
    const tx = this.releases.store.tx;

    return this.ctx.storage.transactionSync(() => {
      const tables = [
        "config",
        "episodes",
        "publication",
        "podcast_schema_migrations",
        "podcast_revisions",
        "released_manifest",
        "releases",
        "command_receipts",
        "audit_records",
        "agent_uploads",
        "public_assets",
        "distribution",
        "migration_notes",
      ];

      const inventory = tables.map((table) => ({
        table,
        count: this.ctx.storage.sql
          .exec<{
            n: number;
          }>(`SELECT COUNT(*) AS n FROM ${table}`)
          .one().n,
      }));

      const version = tokenHash(
        fingerprint([
          inventory,
          tx.show().revision,
          tx.manifest(),
          this.releases.store.allReleases(),
          this.distributionRecords(),
          this.ctx.storage.sql
            .exec<{
              n: number | null;
            }>("SELECT MAX(seq) AS n FROM audit_records")
            .toArray(),
        ]),
      );

      if (d.version && version !== d.version) {
        throw fail(
          "Conflict",
          "Metadata changed during export. Pause editing and retry from the first page.",
        );
      }

      let skip = d.after;

      const records: Array<{
        table: string;
        values: Record<string, string | number | null>;
      }> = [];

      for (const { table, count } of inventory) {
        if (skip >= count) {
          skip -= count;
          continue;
        }

        const rows = this.ctx.storage.sql
          .exec<Record<string, string | number | null>>(
            `SELECT * FROM ${table} ORDER BY rowid LIMIT ? OFFSET ?`,
            100 - records.length,
            skip,
          )
          .toArray();

        records.push(...rows.map((values) => ({ table, values })));
        skip = 0;

        if (records.length === 100) {
          break;
        }
      }

      const total = inventory.reduce((sum, t) => sum + t.count, 0);

      return {
        version,
        records,
        next: d.after + records.length < total ? d.after + records.length : null,
      };
    });
  }
  private podcastDetails(d: Input<"get_podcast">) {
    return {
      ...this.snapshot(d.after),
      ...this.releases.podcast(),
      migration: this.ctx.storage.sql
        .exec<DocumentRow>("SELECT document FROM migration_notes")
        .toArray()
        .map((r) => Schema.decodeUnknownSync(Schema.Json)(JSON.parse(r.document))),
    };
  }
  private saveDistributionCommand(d: Input<"save_distribution">, actor: Actor) {
    const tx = this.releases.store.tx;

    return this.ctx.storage.transactionSync(() => {
      const key = fingerprint([actor.id, "save_distribution", d.slug, d.idempotencyKey]);
      const hash = fingerprint(d);
      const prior = tx.receipt(key);

      if (prior) {
        if (prior.fingerprint !== hash) {
          throw fail("Conflict", "Idempotency key reused with different input.");
        }

        return prior.result;
      }

      const result = this.saveDistribution(d.provider, d.record, d.revision);
      tx.saveReceipt(key, hash, result);

      return result;
    });
  }
  private distributionAction(d: Input<"distribution_action">, actor: Actor) {
    return Effect.gen({ self: this }, function* () {
      const tx = this.releases.store.tx;
      const key = fingerprint([actor.id, "distribution_action", d.slug, d.idempotencyKey]);
      const hash = fingerprint(d);
      const prior = tx.receipt(key);

      if (prior) {
        if (prior.fingerprint !== hash) {
          return yield* Effect.fail(
            fail("Conflict", "Idempotency key reused with different input."),
          );
        }

        return prior.result;
      } else {
        return yield* this.runDistributionActionEffect(d.provider, d.action, d.revision, {
          key,
          hash,
        });
      }
    });
  }
  prepareTransfer(input: Input<"prepare_upload">, actor: Actor) {
    return rpcAsync(this.prepareTransferImpl(input, actor));
  }
  private prepareTransferImpl(input: Input<"prepare_upload">, actor: Actor) {
    return Effect.gen({ self: this }, function* () {
      yield* Effect.try({
        try: () => authorize(actor, "assets:upload", input.slug, Date.now()),
        catch: integrationError,
      });
      const receipt = fingerprint([actor.id, "prepare_upload", input.idempotencyKey]);
      const hash = fingerprint(input);

      const previous = yield* Effect.try({
        try: () => this.preparedTransfer(receipt, hash),
        catch: integrationError,
      });

      if (previous) {
        return previous;
      }

      return yield* Effect.acquireUseRelease(
        startUpload(this.env, input.slug, input),
        (created) =>
          Effect.try({
            try: () =>
              this.ctx.storage.transactionSync(() => {
                const raced = this.preparedTransfer(receipt, hash);

                if (raced) {
                  return raced;
                }

                const value: Transfer = {
                  ...created,
                  receipt,
                  fingerprint: hash,
                  principal: actor.id,
                  actorKind: actor.kind,
                  slug: input.slug,
                  type: input.type,
                  bytes: input.bytes,
                  parts: [],
                  state: "uploading",
                  accessToken: crypto.randomUUID() + crypto.randomUUID(),
                  expiresAt: Date.now() + 3_600_000,
                };

                if (actor.id === "legacy-agent") {
                  value.legacyEpoch = tokenHash(this.env.MCP_TOKEN ?? "");
                }

                this.ctx.storage.sql.exec(
                  "INSERT INTO upload_sessions VALUES (?, ?)",
                  value.key,
                  JSON.stringify(value),
                );

                return value;
              }),
            catch: integrationError,
          }),
        (created, exit) =>
          Exit.isSuccess(exit) && exit.value.key === created.key
            ? Effect.void
            : Effect.tryPromise({
                try: () =>
                  this.env.PRIVATE.resumeMultipartUpload(created.key, created.uploadId).abort(),
                catch: integrationError,
              }).pipe(Effect.orDie),
      );
    });
  }
  private preparedTransfer(receipt: string, hash: string) {
    const previous = this.ctx.storage.sql
      .exec<DocumentRow>(
        "SELECT document FROM upload_sessions WHERE json_extract(document,'$.receipt')=?",
        receipt,
      )
      .toArray()[0];

    if (!previous) {
      return null;
    }

    const saved = Schema.decodeUnknownSync(TransferRecord)(JSON.parse(previous.document));

    if (saved.fingerprint !== hash) {
      throw fail("Conflict", "Upload idempotency key reused with different metadata.");
    }

    saved.expiresAt = Date.now() + 3_600_000;
    this.ctx.storage.sql.exec(
      "UPDATE upload_sessions SET document=? WHERE key=?",
      JSON.stringify(saved),
      saved.key,
    );

    return saved;
  }
  transferAccess(key: string, uploadId: string, token: string) {
    const row = this.ctx.storage.sql
      .exec<DocumentRow>("SELECT document FROM upload_sessions WHERE key=?", key)
      .toArray()[0];

    if (!row) {
      return null;
    }

    const value = Schema.decodeUnknownSync(TransferRecord)(JSON.parse(row.document));

    if (
      value.uploadId !== uploadId ||
      value.expiresAt < Date.now() ||
      tokenHash(value.accessToken) !== tokenHash(token)
    ) {
      return null;
    }

    return {
      principal: value.principal,
      slug: value.slug,
      actorKind: value.actorKind,
      legacyEpoch: value.legacyEpoch,
    };
  }
  transfer(key: string, uploadId: string, actor: Actor) {
    return rpcSync(() => this.transferImpl(key, uploadId, actor));
  }
  private transferImpl(key: string, uploadId: string, actor: Actor) {
    authorize(actor, "assets:upload", this.show().slug, Date.now());

    const row = this.ctx.storage.sql
      .exec<DocumentRow>("SELECT document FROM upload_sessions WHERE key=?", key)
      .toArray()[0];

    if (!row) {
      throw fail("NotFound", "Upload not found.");
    }

    const value = Schema.decodeUnknownSync(TransferRecord)(JSON.parse(row.document));

    if (value.uploadId !== uploadId || (actor.kind !== "owner" && value.principal !== actor.id)) {
      throw fail("Forbidden", "Upload belongs to another principal.");
    }

    value.expiresAt = Date.now() + 3_600_000;
    this.ctx.storage.sql.exec(
      "UPDATE upload_sessions SET document=? WHERE key=?",
      JSON.stringify(value),
      key,
    );

    return value;
  }
  beginTransfer(key: string, uploadId: string, actor: Actor, operation: TransferOperation) {
    return rpcSync(() => {
      const claim = beginTransfer(this.transferImpl(key, uploadId, actor), operation, Date.now());
      this.storeTransfer(claim.transfer);

      return claim;
    });
  }
  finishTransfer(key: string, uploadId: string, actor: Actor, id: string, event: TransferEvent) {
    return rpcSync(() => {
      const value = finishTransfer(this.transferImpl(key, uploadId, actor), id, event);
      this.storeTransfer(value);

      return value;
    });
  }
  private storeTransfer(value: Transfer) {
    transferState(value);
    this.ctx.storage.sql.exec(
      "UPDATE upload_sessions SET document=? WHERE key=?",
      JSON.stringify(value),
      value.key,
    );
  }
  preview(key: string, actor: Actor) {
    return rpcAsync(this.previewImpl(key, actor));
  }
  private previewImpl(key: string, actor: Actor) {
    return Effect.gen({ self: this }, function* () {
      const slug = (yield* Effect.try({ try: () => this.show(), catch: integrationError })).slug;
      yield* Effect.try({
        try: () => authorize(actor, "assets:preview", slug, Date.now()),
        catch: integrationError,
      });

      if (!new RegExp(`^uploads/${slug}/[a-f0-9-]{36}\\.(mp3|m4a|jpg|png)$`).test(key)) {
        return yield* Effect.fail(fail("Forbidden", "Asset is outside this podcast."));
      }

      if (
        !(yield* Effect.tryPromise({
          try: () => this.env.PRIVATE.head(key),
          catch: integrationError,
        })) &&
        !(yield* Effect.tryPromise({
          try: () => this.env.PUBLIC.head(publicKey(key)),
          catch: integrationError,
        }))
      ) {
        return yield* Effect.fail(fail("NotFound", "Asset not found."));
      }

      const token = crypto.randomUUID() + crypto.randomUUID();
      const expiresAt = Date.now() + 300_000;
      yield* Effect.try({
        try: () =>
          this.ctx.storage.sql.exec("DELETE FROM preview_tokens WHERE expires_at<?", Date.now()),
        catch: integrationError,
      });
      yield* Effect.try({
        try: () =>
          this.ctx.storage.sql.exec(
            "INSERT INTO preview_tokens VALUES (?, ?, ?, ?)",
            tokenHash(token),
            key,
            actor.kind === "owner"
              ? "owner"
              : actor.id === "legacy-agent"
                ? `legacy:${tokenHash(this.env.MCP_TOKEN ?? "")}`
                : actor.id,
            expiresAt,
          ),
        catch: integrationError,
      });

      return { token, expiresAt };
    });
  }
  previewAccess(token: string) {
    return (
      this.ctx.storage.sql
        .exec<{
          key: string;
          principal: string;
        }>(
          "SELECT key, principal FROM preview_tokens WHERE hash=? AND expires_at>?",
          tokenHash(token),
          Date.now(),
        )
        .toArray()[0] ?? null
    );
  }
  alarm() {
    return Effect.runPromise(
      Effect.gen({ self: this }, function* () {
        yield* this.releases.alarm();
      }),
    );
  }
}

function commandFailure(error: Error) {
  if (error instanceof DomainError) {
    return {
      ok: false as const,
      error: { code: error.code, message: error.message, retryable: error.retryable },
    };
  }

  const known = /^(4\d\d):([\s\S]*)$/.exec(error.message);

  return {
    ok: false as const,
    error: {
      code: known
        ? (new Map<string, typeof DomainError.prototype.code>([
            ["400", "Validation"],
            ["403", "Forbidden"],
            ["404", "NotFound"],
            ["409", "Conflict"],
            ["412", "Precondition"],
          ]).get(known[1]) ?? "Validation")
        : ("Storage" as const),
      message: known?.[2] ?? "Operation failed. Retry with the same idempotency key.",
      retryable: !known,
    },
  };
}
