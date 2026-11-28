import { rpcAsync, rpcSync } from "./rpc";
import { Schema } from "effect";
import {
  operations,
  decodeCommand,
  type Command,
  Show as ShowContract,
  Asset,
  TransferSchema,
  DistributionRecord as DistributionRecordSchema,
  ShowInput,
  EpisodeInput,
  DomainError,
  fail,
  type Actor,
  type Operation,
  type Input,
} from "@r2cast/contracts";
import { authorize, validate } from "@r2cast/core";
import { ReleaseService } from "./release-service";
import { GrantStore } from "./grants";
import { FeedbackStore } from "./feedback";
import { tokenHash } from "./grants";
import { startUpload } from "./uploads";
import { fingerprint } from "@r2cast/core";
import { migrateRevisionHistory, recordRevision } from "@r2cast/worker/storage/revisions";
import { DurableObject } from "cloudflare:workers";
import {
  agentMetadataSchema,
  episodeSchema,
  publicKey,
  readiness,
  type Episode,
  type Publication,
  type Show,
} from "./model";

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
  type DistributionRecord,
  type Provider,
} from "./distribution";

type DocumentRow = { document: string };

const TransferRecord = Schema.Struct({
  key: TransferSchema.fields.key,
  uploadId: TransferSchema.fields.uploadId,
  partBytes: TransferSchema.fields.partBytes,
  receipt: Schema.String,
  fingerprint: Schema.String,
  principal: Schema.String,
  actorKind: Schema.Literals(["owner", "agent"]),
  legacyEpoch: Schema.mutableKey(Schema.optionalKey(Schema.String)),
  slug: Schema.String,
  type: Asset.fields.type,
  bytes: Schema.Number,
  parts: Schema.mutableKey(Schema.mutable(TransferSchema.fields.parts)),
  state: Schema.mutableKey(TransferSchema.fields.state),
  accessToken: Schema.String,
  expiresAt: Schema.mutableKey(Schema.Number),
});

export type Transfer = typeof TransferRecord.Type;

const createReceipt = Schema.Struct({ result: Schema.NullOr(Schema.String) });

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
    return rpcAsync(async () => {
      const result = this.ctx.storage.transactionSync(() =>
        this.feedback.context(input, actor, this.env),
      );

      if (result.contextId) await this.feedback.scheduleCleanup();

      return result;
    });
  }
  prepareFeedback(input: Input<"prepare_ui_feedback">, actor: Actor) {
    return rpcAsync(async () => {
      const result = this.ctx.storage.transactionSync(() =>
        this.feedback.prepare(input, actor, this.env),
      );

      await this.feedback.scheduleCleanup();

      return result;
    });
  }
  reviewFeedback(
    operation: "list_ui_feedback" | "delete_ui_feedback",
    input: Input<typeof operation>,
    actor: Actor,
  ) {
    return rpcSync(() => {
      if (actor.kind !== "owner")
        throw fail("Forbidden", "Only the owner can manage local feedback drafts.");

      if (operation === "list_ui_feedback")
        return this.feedback.list(
          Schema.decodeUnknownSync(operations.list_ui_feedback.input)(input).after,
          this.env,
        );

      return this.feedback.remove(
        Schema.decodeUnknownSync(operations.delete_ui_feedback.input)(input).id,
      );
    });
  }
  async alarm() {
    await this.feedback.alarm();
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
        .exec<{ fingerprint: string; document: string }>(
          "SELECT fingerprint,document FROM installation_receipts WHERE key=?",
          key,
        )
        .toArray()[0];

      if (previous) {
        if (previous.fingerprint !== fingerprint(input))
          return { error: "Idempotency key reused with different input." };

        return {
          result: Schema.decodeUnknownSync(createReceipt)(JSON.parse(previous.document)).result,
        };
      }

      if (this.exists(input.slug)) return { error: "A podcast with this address already exists." };
      this.create(input.slug);

      if (actor.kind === "agent") this.grants.grantCreatedShow(actor.id, input.slug);
      this.ctx.storage.sql.exec(
        "INSERT INTO installation_receipts VALUES (?, ?, ?)",
        key,
        fingerprint(input),
        JSON.stringify({ result: null }),
      );

      return { result: null };
    });
  }
  completeCreate(input: Input<"create_podcast">, actor: Actor, result: string): string {
    return this.ctx.storage.transactionSync(() => {
      authorize(actor, "podcasts:create", input.slug, Date.now());
      const key = fingerprint([actor.id, "create_podcast", input.slug, input.idempotencyKey]);

      const prior = this.ctx.storage.sql
        .exec<{ document: string }>("SELECT document FROM installation_receipts WHERE key=?", key)
        .one();

      const saved = Schema.decodeUnknownSync(createReceipt)(JSON.parse(prior.document)).result;

      if (saved) return saved;
      this.ctx.storage.sql.exec(
        "UPDATE installation_receipts SET document=? WHERE key=?",
        JSON.stringify({ result }),
        key,
      );

      return result;
    });
  }
  create(slug: string) {
    if (this.exists(slug)) throw new Error("409:A podcast with this address already exists.");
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
      .exec<{ slug: string; createdAt: string }>(
        "SELECT * FROM shows WHERE slug > ? ORDER BY slug LIMIT 51",
        after,
      )
      .toArray();

    const items = rows.slice(0, 50);

    return {
      items,
      next: rows.length > 50 ? items.at(-1)!.slug : null,
      total: this.ctx.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shows").one().n,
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

      if (inserted.toArray().length) recordRevision(sql, "show", slug, 1, document);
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
  private publication(): Publication {
    const value = this.ctx.storage.sql
      .exec<Publication & Record<string, SqlStorageValue>>(
        "SELECT revision, publishedRevision, lastPublishedAt, error FROM publication WHERE id=1",
      )
      .one();

    const pending = this.releases.store.tx
      .releases()
      .filter((r) => ["queued", "scheduled", "publishing"].includes(r.status));

    return { ...value, error: pending.find((r) => r.error)?.error ?? null };
  }
  private episode(id: string): Episode | null {
    const item = this.releases.store.tx.episode(id);

    if (!item) return null;
    const ref = this.releases.store.tx.manifest().episodes[id];

    const pending = this.releases.store.tx
      .releases()
      .find((r) => r.episodeId === id && ["queued", "scheduled", "publishing"].includes(r.status));

    const source = this.episodeSource(id);

    const accepted = this.releases.store.tx
      .releases()
      .find((r) => r.episodeId === id && r.acceptedAt && r.status !== "cancelled");

    const publishAt = pending?.at ?? ref?.publishedAt ?? null;

    return {
      ...item,
      source,
      approvedAt: accepted?.acceptedAt ?? null,
      status:
        pending?.status === "scheduled" ? "scheduled" : ref || pending ? "published" : "draft",
      publishAt,
    };
  }

  private episodeSource(id: string) {
    const first = this.ctx.storage.sql
      .exec<{ document: string }>(
        "SELECT document FROM audit_records WHERE json_extract(document,'$.resource')=? AND json_extract(document,'$.operation')='save_episode' ORDER BY seq LIMIT 1",
        id,
      )
      .toArray()[0];

    return first && JSON.parse(first.document).source === "legacy-mcp"
      ? ("agent" as const)
      : ("studio" as const);
  }

  getEpisode(id: string) {
    const episode = this.episode(id);

    if (!episode) throw new Error("404:Episode not found.");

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
      .exec<{ episode_id: string }>(
        "SELECT episode_id FROM agent_uploads WHERE key=? AND upload_id=?",
        key,
        uploadId,
      )
      .toArray()[0];

    if (!row) throw new Error("403:This is not an agent upload.");

    return row.episode_id;
  }

  async submitAgentDraft(key: string, uploadId: string, metadata: Schema.Json) {
    const data = agentMetadataSchema.parse(metadata);
    const id = this.checkAgentUpload(key, uploadId);
    // Repeating a submission returns the same episode, even after owner approval.
    const previous = this.episode(id);

    if (previous) return previous;
    const object = await this.env.PRIVATE.head(key);

    if (!object || object.size !== Number(object.customMetadata?.bytes))
      throw new Error("400:Complete the audio upload before submitting a draft.");

    const audio = Schema.decodeUnknownSync(Asset)({
      key,
      bytes: object.size,
      type: object.httpMetadata?.contentType,
    });

    try {
      return await this.persistEpisode(
        id,
        { ...data, audio, status: "draft", publishAt: null },
        0,
        "agent",
      );
    } catch (error) {
      // Two successful clients can retry the same upload concurrently.
      const saved = this.episode(id);

      if (saved) return saved;
      throw error;
    }
  }

  snapshot(after = "") {
    const rows = this.ctx.storage.sql
      .exec<DocumentRow & { id: string }>(
        "SELECT id, document FROM episodes WHERE id > ? ORDER BY id LIMIT 51",
        after,
      )
      .toArray();

    const items: Episode[] = rows.slice(0, 50).map((r) => this.episode(r.id)!);

    const stats = {
      total: this.ctx.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM episodes").one().n,
      live: Object.keys(this.releases.store.tx.manifest().episodes).length,
      scheduled: this.releases.store.tx.releases().filter((r) => r.status === "scheduled").length,
    };

    const show = this.show();

    return {
      show,
      episodes: items,
      next: rows.length > 50 ? items.at(-1)!.id : null,
      stats,
      publication: this.publication(),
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
    return providerSchema.options.map((provider) => this.distributionRecord(provider));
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

    if (!entry) return null;
    const [id, ref] = entry;
    const episode = this.releases.store.tx.revision("episode", id, ref.revision);

    return episode
      ? { ...episode, status: "published" as const, publishAt: ref.publishedAt }
      : null;
  }
  async distributionSnapshot() {
    await this.releases.migrate();
    const manifest = this.releases.store.tx.manifest();

    const show = manifest.show
      ? this.releases.store.tx.revision("show", this.show().slug, manifest.show)!
      : this.show();

    const publication = this.publication();
    const report = await checkDistribution(this.env, show, publication, this.latestPublished());

    if (publication.revision !== this.publication().revision)
      throw new Error("409:Podcast changed during the readiness check. Refresh and try again.");

    return {
      ...report,
      title: show.title,
      ownerEmail: show.email,
      providers: providers(report.feedUrl, !!podcastIndexCredentials(this.env)).map((provider) => ({
        ...provider,
        record: this.distributionRecord(provider.id),
      })),
    };
  }
  saveDistribution(providerInput: string, input: Schema.Json, expectedRevision: number) {
    const provider = providerSchema.parse(providerInput);
    const data = distributionUpdateSchema.parse(input);

    if (!validListingUrl(provider, data.listingUrl))
      throw new Error("400:Use this directory's HTTPS podcast listening link.");

    if (data.status === "listed" && !data.listingUrl)
      throw new Error("400:Add the listening link before marking the show as listed.");
    const previous = this.distributionRecord(provider);

    if (previous.revision !== expectedRevision)
      throw new Error("409:Distribution changed in another tab. Refresh before saving.");
    const feedUrl = `${this.env.PUBLIC_BASE_URL.replace(/\/$/, "")}/shows/${this.show().slug}/feed.xml`;

    return this.storeDistribution({
      ...previous,
      ...data,
      provider,
      revision: previous.revision + 1,
      source: "owner",
      feedUrl,
      updatedAt: new Date().toISOString(),
      checkedAt: null,
      lastError: null,
      pendingUntil: null,
    });
  }
  async runDistributionAction(
    providerInput: string,
    action: "submit" | "check",
    expectedRevision: number,
    receipt?: { key: string; hash: string },
  ) {
    const provider = providerSchema.parse(providerInput);

    if (provider !== "podcast_index")
      throw new Error("400:This directory requires the owner's guided submission flow.");

    if (!podcastIndexCredentials(this.env))
      throw new Error("400:Configure Podcast Index credentials first. See docs/distribution.md.");
    const report = await this.distributionSnapshot();

    if (action === "submit" && !report.ready)
      throw new Error("400:Complete the feed readiness checks before submitting.");
    const previous = this.distributionRecord(provider);

    if (previous.revision !== expectedRevision)
      throw new Error("409:Distribution changed in another tab. Refresh before trying again.");

    if (previous.pendingUntil && previous.pendingUntil > Date.now())
      throw new Error("409:A directory request is already in progress. Refresh in a moment.");

    if (previous.feedUrl && previous.feedUrl !== report.feedUrl)
      throw new Error(
        "409:The RSS address changed. Update the existing directory listing, then save its status before continuing.",
      );

    if (action === "submit" && ["submitted", "listed"].includes(previous.status))
      return this.rememberDistribution(previous, receipt);

    const pending = this.persistDistribution(
      {
        ...previous,
        feedUrl: report.feedUrl,
        revision: previous.revision + 1,
        pendingUntil: Date.now() + 30000,
        updatedAt: new Date().toISOString(),
      },
      receipt,
    );

    return this.requestDistribution(action, pending, receipt);
  }

  private rememberDistribution(
    record: DistributionRecord,
    receipt?: { key: string; hash: string },
  ) {
    if (receipt)
      this.ctx.storage.sql.exec(
        "INSERT INTO command_receipts VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET document=excluded.document",
        receipt.key,
        receipt.hash,
        JSON.stringify(record),
      );

    return record;
  }
  private persistDistribution(record: DistributionRecord, receipt?: { key: string; hash: string }) {
    return this.ctx.storage.transactionSync(() =>
      this.rememberDistribution(this.storeDistribution(record), receipt),
    );
  }
  private async requestDistribution(
    action: "submit" | "check",
    pending: DistributionRecord,
    receipt?: { key: string; hash: string },
  ) {
    const provider = pending.provider;

    // Persist the attempt before the network call. A lost response can be checked
    // or retried by feed URL after this short lease; no background polling is needed.
    try {
      const result =
        action === "submit"
          ? await submitToPodcastIndex(this.env, pending.feedUrl!)
          : await checkPodcastIndex(this.env, pending.feedUrl!);

      if (this.distributionRecord(provider).revision !== pending.revision)
        return this.rememberDistribution(this.distributionRecord(provider), receipt);

      return this.persistDistribution(
        {
          ...pending,
          ...result,
          source: result ? "api" : pending.source,
          revision: pending.revision + 1,
          updatedAt: new Date().toISOString(),
          checkedAt: action === "check" ? new Date().toISOString() : null,
          pendingUntil: null,
          lastError: result
            ? null
            : "Podcast Index has not returned a listing yet. Try checking again later.",
        },
        receipt,
      );
    } catch (error) {
      if (this.distributionRecord(provider).revision !== pending.revision)
        return this.rememberDistribution(this.distributionRecord(provider), receipt);
      const message = error instanceof Error && /^(?:400|502):(.+)$/.exec(error.message)?.[1];

      return this.persistDistribution(
        {
          ...pending,
          status: action === "submit" ? "needs_attention" : pending.status,
          revision: pending.revision + 1,
          pendingUntil: null,
          updatedAt: new Date().toISOString(),
          lastError:
            message ||
            "The directory request could not be confirmed. Check listing before retrying.",
        },
        receipt,
      );
    }
  }

  saveShow(input: Schema.Json, expectedRevision: number) {
    return rpcAsync(() => this.saveShowImpl(input, expectedRevision));
  }
  private async saveShowImpl(input: Schema.Json, expectedRevision: number) {
    await this.releases.migrate();

    const show = Schema.decodeUnknownSync(ShowInput)({
      ...this.releases.store.tx.show(),
      ...Schema.decodeUnknownSync(Schema.JsonObject)(input),
    });

    await this.releases.saveShow(
      {
        slug: this.show().slug,
        show,
        revision: expectedRevision,
        idempotencyKey: crypto.randomUUID(),
      },
      compatibilityOwner,
    );

    return this.snapshot();
  }

  async saveEpisode(id: string, input: Schema.Json, expectedRevision: number) {
    try {
      return await this.persistEpisode(id, input, expectedRevision, "studio");
    } catch (error) {
      if (error instanceof DomainError)
        throw new Error(
          `${{ Validation: 400, Forbidden: 403, NotFound: 404, Conflict: 409, Precondition: 412, Storage: 503, Transport: 502 }[error.code]}:${error.message}`,
        );
      throw error;
    }
  }

  private ensureSchedulingShow(
    data: ReturnType<typeof episodeSchema.parse>,
    source: "studio" | "agent",
  ) {
    if (
      source === "studio" &&
      data.status === "scheduled" &&
      !this.releases.store.tx.manifest().show
    )
      throw fail(
        "Precondition",
        "Release show settings before scheduling the first episode. Open the show setup task.",
      );
  }

  private async persistEpisode(
    id: string,
    input: Schema.Json,
    expectedRevision: number,
    source: "studio" | "agent",
  ) {
    await this.releases.migrate();
    const data = episodeSchema.parse(input);
    const previous = this.episode(id);

    this.ensureSchedulingShow(data, source);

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
                shows: [this.show().slug],
                capabilities: ["drafts:write"],
                expiresAt: null,
                revokedAt: null,
              },
            ],
          }
        : compatibilityOwner;

    const saved = await this.releases.saveEpisode(
      {
        slug: this.show().slug,
        id,
        revision: expectedRevision,
        episode: Schema.decodeUnknownSync(EpisodeInput)({
          ...this.releases.store.tx.episode(id),
          ...Schema.decodeUnknownSync(Schema.JsonObject)(input),
        }),
        carryMarkers: false,
        idempotencyKey: crypto.randomUUID(),
      },
      actor,
    );

    // Compatibility only translates an explicit state change. Editing metadata
    // of a live or scheduled episode never authorizes a new release.
    if (
      source === "studio" &&
      data.status !== "draft" &&
      (!previous || data.status !== previous.status)
    ) {
      await this.releaseCompatibilityEpisode(id, saved.revision, data);
    }

    if (source === "studio" && data.status === "draft" && previous && previous.status !== "draft") {
      await this.withdrawCompatibilityEpisode(id);
    }

    return {
      ...this.episode(id)!,
      source,
      approvedAt: source === "studio" && data.status !== "draft" ? new Date().toISOString() : null,
    };
  }

  private async releaseCompatibilityEpisode(
    id: string,
    revision: number,
    data: ReturnType<typeof episodeSchema.parse>,
  ) {
    const tx = this.releases.store.tx;
    const manifest = tx.manifest();

    const release = await this.releases.prepare(
      {
        slug: this.show().slug,
        episodeId: id,
        episodeRevision: revision,
        showRevision: manifest.show ? null : this.show().revision,
        expectedShow: manifest.show,
        expectedEpisode: manifest.episodes[id]?.revision ?? null,
        withdraw: false,
        idempotencyKey: crypto.randomUUID(),
      },
      compatibilityOwner,
    );

    const input = {
      slug: this.show().slug,
      releaseId: release.id,
      idempotencyKey: crypto.randomUUID(),
    };

    const accepted = data.status === "scheduled" ? { ...input, at: data.publishAt! } : input;
    await this.releases.accept(accepted, compatibilityOwner, data.status === "scheduled");
  }
  private async withdrawCompatibilityEpisode(id: string) {
    const tx = this.releases.store.tx;
    const manifest = tx.manifest();

    for (const pending of tx
      .releases()
      .filter((r) => r.episodeId === id && ["queued", "scheduled"].includes(r.status)))
      await this.releases.cancel(
        { slug: this.show().slug, releaseId: pending.id, idempotencyKey: crypto.randomUUID() },
        compatibilityOwner,
      );
    const ref = manifest.episodes[id];

    if (ref) {
      const release = await this.releases.prepare(
        {
          slug: this.show().slug,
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

      await this.releases.accept(
        { slug: this.show().slug, releaseId: release.id, idempotencyKey: crypto.randomUUID() },
        compatibilityOwner,
        false,
      );
    }
  }

  async republish() {
    // Rebuild only released state. Releasing edited show settings is a separate
    // explicit command, so this compatibility endpoint cannot leak a draft.
    const manifest = this.releases.store.tx.manifest();

    if (!manifest.show) throw new Error("409:Publish an explicit show release first.");

    const release = await this.releases.prepare(
      {
        slug: this.show().slug,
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

    await this.releases.accept(
      { slug: this.show().slug, releaseId: release.id, idempotencyKey: crypto.randomUUID() },
      compatibilityOwner,
      false,
    );

    return { queued: true, releaseId: release.id };
  }

  async command(operation: Operation, input: Schema.Json, actor: Actor) {
    try {
      const definition = operations[operation];
      const command = decodeCommand(operation, input);
      const data = command.input;
      const scope = "slug" in data ? data.slug : this.show().slug;
      authorize(actor, definition.capability, scope, Date.now());

      if (operation !== "export_metadata") await this.releases.migrate();
      const value = await this.applyCommand(command, actor);

      return { ok: true as const, value: Schema.decodeUnknownSync(Schema.Json)(value) };
    } catch (error) {
      if (error instanceof DomainError)
        return {
          ok: false as const,
          error: { code: error.code, message: error.message, retryable: error.retryable },
        };
      const known = error instanceof Error ? /^(4\d\d):([\s\S]*)$/.exec(error.message) : null;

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
              ]).get(known[1]!) ?? "Validation")
            : ("Storage" as const),
          message: known?.[2] ?? "Operation failed. Retry with the same idempotency key.",
          retryable: !known,
        },
      };
    }
  }

  private async applyCommand(command: Command, actor: Actor) {
    const tx = this.releases.store.tx;

    switch (command.operation) {
      case "export_metadata":
        return this.exportMetadata(command.input);

      case "save_podcast":
        return await this.releases.saveShow(command.input, actor);
      case "save_episode":
        return await this.releases.saveEpisode(command.input, actor);
      case "prepare_release":
        return await this.releases.prepare(command.input, actor);
      case "publish_release":
        return await this.releases.accept(command.input, actor, false);
      case "schedule_release":
        return await this.releases.accept(command.input, actor, true);
      case "cancel_release":
        return await this.releases.cancel(command.input, actor);
      case "get_podcast":
        return this.podcastDetails(command.input);

      case "get_episode":
        return this.episodeDetails(command.input);

      case "get_revision":
        return this.revisionDetails(command.input);

      case "validate":
        return this.validateRevision(command.input);

      case "get_release":
        const release = tx.release(command.input.releaseId);

        if (!release) throw fail("NotFound", "Release not found.");

        return release;
      case "list_releases":
        return this.listReleases(command.input);

      case "retry_release":
        return this.retryRelease(command.input, actor);

      case "get_distribution":
        return await this.distributionSnapshot();
      case "save_distribution":
        return this.saveDistributionCommand(command.input, actor);

      case "distribution_action":
        return this.distributionAction(command.input, actor);

      default:
        throw fail("Validation", "Unsupported podcast operation.");
    }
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
        count: this.ctx.storage.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`).one()
          .n,
      }));

      const version = tokenHash(
        fingerprint([
          inventory,
          tx.show().revision,
          tx.manifest(),
          tx.releases(),
          this.distributionRecords(),
          this.ctx.storage.sql
            .exec<{ n: number | null }>("SELECT MAX(seq) AS n FROM audit_records")
            .toArray(),
        ]),
      );

      if (d.version && version !== d.version)
        throw fail(
          "Conflict",
          "Metadata changed during export. Pause editing and retry from the first page.",
        );
      let skip = d.after;
      const records: { table: string; values: Record<string, string | number | null> }[] = [];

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

        if (records.length === 100) break;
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
    const tx = this.releases.store.tx;
    const manifest = tx.manifest();

    return {
      ...this.snapshot(d.after),
      show: tx.show(),
      manifest,
      releasedShow: manifest.show ? tx.revision("show", d.slug, manifest.show) : null,
      releases: tx
        .releases()
        .filter((r) => ["queued", "scheduled", "publishing"].includes(r.status)),
      migration: this.ctx.storage.sql
        .exec<DocumentRow>("SELECT document FROM migration_notes")
        .toArray()
        .map((r) => JSON.parse(r.document)),
    };
  }

  private episodeDetails(d: Input<"get_episode">) {
    const tx = this.releases.store.tx;
    const episode = tx.episode(d.id);

    if (!episode) throw fail("NotFound", "Episode not found.");
    const ref = tx.manifest().episodes[d.id];

    return {
      working: episode,
      released: ref ? tx.revision("episode", d.id, ref.revision) : null,
      publishedAt: ref?.publishedAt ?? null,
      pending: tx
        .releases()
        .filter(
          (r) => r.episodeId === d.id && ["queued", "scheduled", "publishing"].includes(r.status),
        ),
    };
  }

  private revisionDetails(d: Input<"get_revision">) {
    const tx = this.releases.store.tx;

    const value =
      d.kind === "show"
        ? tx.revision("show", d.id, d.revision)
        : tx.revision("episode", d.id, d.revision);

    if (!value) throw fail("NotFound", "Revision not found.");

    return value;
  }

  private validateRevision(d: Input<"validate">) {
    const tx = this.releases.store.tx;

    const episode = d.id
      ? d.revision
        ? tx.revision("episode", d.id, d.revision)
        : tx.episode(d.id)
      : undefined;

    if (d.id && !episode) throw fail("NotFound", "Episode revision not found.");

    return validate(tx.show(), episode ?? undefined);
  }

  private listReleases(d: Input<"list_releases">) {
    const tx = this.releases.store.tx;

    const rows = tx
      .releases()
      .filter((r) => r.id > d.after)
      .slice(0, 51);

    return { items: rows.slice(0, 50), next: rows.length > 50 ? rows[49]!.id : null };
  }

  private async retryRelease(d: Input<"retry_release">, actor: Actor) {
    const tx = this.releases.store.tx;
    const key = fingerprint([actor.id, "retry_release", d.slug, d.idempotencyKey]);
    const hash = fingerprint(d);
    const prior = tx.receipt(key);

    if (prior) {
      if (prior.fingerprint !== hash)
        throw fail("Conflict", "Idempotency key reused with different input.");

      return prior.result;
    }

    const release = tx.release(d.releaseId);

    if (!release) throw fail("NotFound", "Release not found.");

    if (["publishing", "queued", "scheduled"].includes(release.status))
      await this.ctx.storage.setAlarm(Date.now() + 100);

    return this.ctx.storage.transactionSync(() => {
      const raced = tx.receipt(key);

      if (raced) {
        if (raced.fingerprint !== hash)
          throw fail("Conflict", "Idempotency key reused with different input.");

        return raced.result;
      }

      tx.saveReceipt(key, hash, release);

      return release;
    });
  }

  private saveDistributionCommand(d: Input<"save_distribution">, actor: Actor) {
    const tx = this.releases.store.tx;

    return this.ctx.storage.transactionSync(() => {
      const key = fingerprint([actor.id, "save_distribution", d.slug, d.idempotencyKey]);
      const hash = fingerprint(d);
      const prior = tx.receipt(key);

      if (prior) {
        if (prior.fingerprint !== hash)
          throw fail("Conflict", "Idempotency key reused with different input.");

        return prior.result;
      }

      const result = this.saveDistribution(d.provider, d.record, d.revision);
      tx.saveReceipt(key, hash, result);

      return result;
    });
  }

  private async distributionAction(d: Input<"distribution_action">, actor: Actor) {
    const tx = this.releases.store.tx;
    const key = fingerprint([actor.id, "distribution_action", d.slug, d.idempotencyKey]);
    const hash = fingerprint(d);
    const prior = tx.receipt(key);

    if (prior) {
      if (prior.fingerprint !== hash)
        throw fail("Conflict", "Idempotency key reused with different input.");

      return prior.result;
    } else
      return await this.runDistributionAction(d.provider, d.action, d.revision, {
        key,
        hash,
      });
  }

  prepareTransfer(input: Input<"prepare_upload">, actor: Actor) {
    return rpcAsync(() => this.prepareTransferImpl(input, actor));
  }
  private async prepareTransferImpl(input: Input<"prepare_upload">, actor: Actor) {
    authorize(actor, "assets:upload", input.slug, Date.now());
    const receipt = fingerprint([actor.id, "prepare_upload", input.idempotencyKey]);
    const hash = fingerprint(input);

    const previous = this.ctx.storage.sql
      .exec<DocumentRow>(
        "SELECT document FROM upload_sessions WHERE json_extract(document,'$.receipt')=?",
        receipt,
      )
      .toArray()[0];

    if (previous) {
      const saved = Schema.decodeUnknownSync(TransferRecord)(JSON.parse(previous.document));

      if (saved.fingerprint !== hash)
        throw fail("Conflict", "Upload idempotency key reused with different metadata.");
      saved.expiresAt = Date.now() + 3600000;
      this.ctx.storage.sql.exec(
        "UPDATE upload_sessions SET document=? WHERE key=?",
        JSON.stringify(saved),
        saved.key,
      );

      return saved;
    }

    const created = await startUpload(this.env, input.slug, input);

    // If another request won while R2 was awaited, abort this unused multipart.
    const raced = this.ctx.storage.sql
      .exec<DocumentRow>(
        "SELECT document FROM upload_sessions WHERE json_extract(document,'$.receipt')=?",
        receipt,
      )
      .toArray()[0];

    if (raced) {
      await this.env.PRIVATE.resumeMultipartUpload(created.key, created.uploadId).abort();
      const saved = Schema.decodeUnknownSync(TransferRecord)(JSON.parse(raced.document));

      if (saved.fingerprint !== hash) throw fail("Conflict", "Upload idempotency key reused.");

      return saved;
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
      expiresAt: Date.now() + 3600000,
    };

    if (actor.id === "legacy-agent") value.legacyEpoch = tokenHash(this.env.MCP_TOKEN ?? "");

    this.ctx.storage.sql.exec(
      "INSERT INTO upload_sessions VALUES (?, ?)",
      value.key,
      JSON.stringify(value),
    );

    return value;
  }
  transferAccess(key: string, uploadId: string, token: string) {
    const row = this.ctx.storage.sql
      .exec<DocumentRow>("SELECT document FROM upload_sessions WHERE key=?", key)
      .toArray()[0];

    if (!row) return null;
    const value = Schema.decodeUnknownSync(TransferRecord)(JSON.parse(row.document));

    if (
      value.uploadId !== uploadId ||
      value.expiresAt < Date.now() ||
      tokenHash(value.accessToken) !== tokenHash(token)
    )
      return null;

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

    if (!row) throw fail("NotFound", "Upload not found.");
    const value = Schema.decodeUnknownSync(TransferRecord)(JSON.parse(row.document));

    if (value.uploadId !== uploadId || (actor.kind !== "owner" && value.principal !== actor.id))
      throw fail("Forbidden", "Upload belongs to another principal.");
    value.expiresAt = Date.now() + 3600000;
    this.ctx.storage.sql.exec(
      "UPDATE upload_sessions SET document=? WHERE key=?",
      JSON.stringify(value),
      key,
    );

    return value;
  }
  recordTransfer(
    key: string,
    uploadId: string,
    actor: Actor,
    update: { part?: R2UploadedPart; state?: Transfer["state"] },
  ) {
    const value = this.transfer(key, uploadId, actor);

    if (update.part) {
      value.parts = value.parts.filter((p) => p.partNumber !== update.part!.partNumber);
      value.parts.push(update.part);
      value.parts.sort((a, b) => a.partNumber - b.partNumber);
    }

    if (update.state) value.state = update.state;
    this.ctx.storage.sql.exec(
      "UPDATE upload_sessions SET document=? WHERE key=?",
      JSON.stringify(value),
      key,
    );

    return value;
  }
  preview(key: string, actor: Actor) {
    return rpcAsync(() => this.previewImpl(key, actor));
  }
  private async previewImpl(key: string, actor: Actor) {
    const slug = this.show().slug;
    authorize(actor, "assets:preview", slug, Date.now());

    if (!new RegExp(`^uploads/${slug}/[a-f0-9-]{36}\\.(mp3|m4a|jpg|png)$`).test(key))
      throw fail("Forbidden", "Asset is outside this podcast.");

    if (!(await this.env.PRIVATE.head(key)) && !(await this.env.PUBLIC.head(publicKey(key))))
      throw fail("NotFound", "Asset not found.");
    const token = crypto.randomUUID() + crypto.randomUUID();
    const expiresAt = Date.now() + 300000;
    this.ctx.storage.sql.exec("DELETE FROM preview_tokens WHERE expires_at<?", Date.now());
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
    );

    return { token, expiresAt };
  }
  previewAccess(token: string) {
    return (
      this.ctx.storage.sql
        .exec<{ key: string; principal: string }>(
          "SELECT key, principal FROM preview_tokens WHERE hash=? AND expires_at>?",
          tokenHash(token),
          Date.now(),
        )
        .toArray()[0] ?? null
    );
  }

  async alarm() {
    await this.releases.alarm();
  }
}
