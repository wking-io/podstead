import { rpcAsync, rpcSync } from "./rpc";
import { Schema } from "effect";
import {
  operations,
  decodeCommand,
  Show as ShowContract,
  Episode as EpisodeContract,
  DistributionRecord as DistributionRecordSchema,
  ShowInput,
  DomainError,
  fail,
} from "@podstead/contracts";
import type { Command, Actor, Operation, Input } from "@podstead/contracts";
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
import { initializeRevisionHistory, recordRevision } from "@podstead/worker/storage/revisions";
import { DurableObject } from "cloudflare:workers";
import { publicKey, readiness } from "./model";
import type { Publication, Show } from "./model";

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

type DocumentRow = { document: string };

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
    return rpcAsync(async () => {
      const result = this.ctx.storage.transactionSync(() =>
        this.feedback.context(input, actor, this.env),
      );

      if (result.contextId) {
        await this.feedback.scheduleCleanup();
      }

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
  async alarm() {
    await this.feedback.alarm();
  }
  actor(token: string) {
    return this.grants.actor(token);
  }
  principal(id: string) {
    return this.grants.principal(id);
  }
  session(email: string): Actor | null {
    if (email.toLowerCase() === this.env.OWNER_EMAIL.toLowerCase()) {
      return { id: email.toLowerCase(), kind: "owner", source: "api", grants: [] };
    }

    return this.grants.collaborators.session(email);
  }
  listCollaborators() {
    return this.grants.collaborators.list();
  }
  addCollaborator(input: Input<"add_collaborator">, actor: string) {
    return rpcSync(() =>
      this.ctx.storage.transactionSync(() => {
        for (const slug of input.shows) {
          if (!this.exists(slug)) {
            throw fail("NotFound", "Podcast not found.");
          }
        }

        return this.grants.collaborators.add(input, actor, this.env.OWNER_EMAIL);
      }),
    );
  }
  revokeCollaborator(input: Input<"revoke_collaborator">, actor: string) {
    return rpcSync(() =>
      this.ctx.storage.transactionSync(() => this.grants.collaborators.revoke(input, actor)),
    );
  }
  connectionGrant(input: Input<"create_grant">, email: string) {
    return rpcSync(() =>
      this.ctx.storage.transactionSync(() => {
        const actor = this.session(email);

        if (!actor) {
          throw fail("Forbidden", "This account has no podcast access.");
        }

        for (const slug of input.shows) {
          authorize(actor, "podcasts:read", slug, Date.now());
        }

        for (const capability of input.capabilities) {
          if (!input.shows.length) {
            authorize(actor, capability, undefined, Date.now());
          }

          for (const slug of input.shows) {
            authorize(actor, capability, slug, Date.now());
          }
        }

        return this.grants.create(
          input,
          actor.id,
          actor.kind === "collaborator" ? actor.id : undefined,
        );
      }),
    );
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

      this.ctx.storage.sql.exec(
        "INSERT INTO shows VALUES (?, ?)",
        input.slug,
        new Date().toISOString(),
      );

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
        .exec<{ document: string }>("SELECT document FROM installation_receipts WHERE key=?", key)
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
      next: rows.length > 50 ? (items.at(-1)?.slug ?? null) : null,
      total: this.ctx.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shows").one().n,
    };
  }
}

export class Podcast extends DurableObject<Env> {
  private releases: ReleaseService;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY CHECK(id=1), document TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS episodes (id TEXT PRIMARY KEY, document TEXT NOT NULL, audio_key TEXT UNIQUE);
      CREATE TABLE IF NOT EXISTS publication (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 0, publishedRevision INTEGER NOT NULL DEFAULT -1, lastPublishedAt TEXT, error TEXT);
      CREATE TABLE IF NOT EXISTS public_assets (key TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS distribution (provider TEXT PRIMARY KEY, document TEXT NOT NULL);
      INSERT OR IGNORE INTO publication (id) VALUES (1);
    `);
    ctx.storage.transactionSync(() => initializeRevisionHistory(ctx.storage.sql));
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

  snapshot(after = "") {
    const rows = this.ctx.storage.sql
      .exec<DocumentRow & { id: string }>(
        "SELECT id, document FROM episodes WHERE id > ? ORDER BY id LIMIT 51",
        after,
      )
      .toArray();

    const manifest = this.releases.store.tx.manifest();
    const pending = this.releases.pending();

    const items = rows
      .slice(0, 50)
      .map((row) => Schema.decodeUnknownSync(EpisodeContract)(JSON.parse(row.document)));

    const stats = {
      total: this.ctx.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM episodes").one().n,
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

    if (!entry) {
      return null;
    }

    const [id, ref] = entry;
    const episode = this.releases.store.tx.revision("episode", id, ref.revision);

    return episode ? { ...episode, publishAt: ref.publishedAt } : null;
  }
  async distributionSnapshot() {
    const manifest = this.releases.store.tx.manifest();

    const show = manifest.show
      ? this.releases.store.tx.revision("show", this.show().slug, manifest.show)
      : this.show();

    if (!show) {
      throw fail("Storage", "Released show revision is missing.");
    }

    const publication = this.publication();
    const report = await checkDistribution(this.env, show, publication, this.latestPublished());

    if (publication.revision !== this.publication().revision) {
      throw new Error("409:Podcast changed during the readiness check. Refresh and try again.");
    }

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
  async runDistributionAction(
    providerInput: string,
    action: "submit" | "check",
    expectedRevision: number,
    receipt?: { key: string; hash: string },
  ) {
    const provider = providerSchema.parse(providerInput);

    if (provider !== "podcast_index") {
      throw new Error("400:This directory requires the owner's guided submission flow.");
    }

    if (!podcastIndexCredentials(this.env)) {
      throw new Error("400:Configure Podcast Index credentials first. See docs/distribution.md.");
    }

    const report = await this.distributionSnapshot();

    if (action === "submit" && !report.ready) {
      throw new Error("400:Complete the feed readiness checks before submitting.");
    }

    const previous = this.distributionRecord(provider);

    const next = transitionDistribution(
      previous,
      {
        kind: "request",
        revision: expectedRevision,
        action,
        feedUrl: report.feedUrl,
      },
      Date.now(),
    );

    if (next === previous) {
      return this.rememberDistribution(previous, receipt);
    }

    const pending = this.persistDistribution(next, receipt);

    return this.requestDistribution(action, pending, receipt);
  }

  private rememberDistribution(
    record: DistributionRecord,
    receipt?: { key: string; hash: string },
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

    try {
      const result =
        action === "submit"
          ? await submitToPodcastIndex(this.env, pending.feedUrl)
          : await checkPodcastIndex(this.env, pending.feedUrl);

      return this.persistDistribution(
        transitionDistribution(
          this.distributionRecord(provider),
          {
            kind: "received",
            revision: pending.revision,
            action,
            result,
          },
          Date.now(),
        ),
        receipt,
      );
    } catch (error) {
      const message = error instanceof Error && /^(?:400|502):(.+)$/.exec(error.message)?.[1];

      return this.persistDistribution(
        transitionDistribution(
          this.distributionRecord(provider),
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
    }
  }

  async command(operation: Operation, input: Schema.Json, actor: Actor) {
    try {
      const definition = operations[operation];
      const command = decodeCommand(operation, input);
      const data = command.input;
      const scope = "slug" in data ? data.slug : this.show().slug;
      authorize(actor, definition.capability, scope, Date.now());

      const value = await this.applyCommand(command, actor);

      return { ok: true as const, value: Schema.decodeUnknownSync(Schema.Json)(value) };
    } catch (error) {
      if (error instanceof DomainError) {
        return {
          ok: false as const,
          error: { code: error.code, message: error.message, retryable: error.retryable },
        };
      }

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
              ]).get(known[1]) ?? "Validation")
            : ("Storage" as const),
          message: known?.[2] ?? "Operation failed. Retry with the same idempotency key.",
          retryable: !known,
        },
      };
    }
  }

  private async applyCommand(command: Command, actor: Actor) {
    switch (command.operation) {
      case "export_metadata":
        return this.exportMetadata(command.input);

      case "save_podcast":
        return await this.releases.saveShow(command.input, actor);
      case "save_episode":
        return await this.releases.saveEpisode(command.input, actor);
      case "import_episode":
        return await this.releases.importEpisode(command.input, actor);
      case "prepare_release":
        return await this.releases.prepare(command.input, actor);
      case "publish_release":
        return await this.releases.accept({ kind: "publish", input: command.input }, actor);
      case "schedule_release":
        return await this.releases.accept({ kind: "schedule", input: command.input }, actor);
      case "cancel_release":
        return await this.releases.cancel(command.input, actor);
      case "get_podcast":
        return this.podcastDetails(command.input);

      case "get_episode":
        return this.releases.episode(command.input.id);

      case "get_revision":
        return this.releases.revision(command.input);

      case "validate":
        return this.releases.validate(command.input);

      case "get_release":
        return this.releases.get(command.input.releaseId);
      case "list_releases":
        return this.releases.list(command.input.after);

      case "retry_release":
        return await this.releases.retry(command.input, actor);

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
        "podcast_revisions",
        "released_manifest",
        "releases",
        "command_receipts",
        "audit_records",
        "public_assets",
        "distribution",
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
          this.releases.store.allReleases(),
          this.distributionRecords(),
          this.ctx.storage.sql
            .exec<{ n: number | null }>("SELECT MAX(seq) AS n FROM audit_records")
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
      const records: Array<{ table: string; values: Record<string, string | number | null> }> = [];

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

  private async distributionAction(d: Input<"distribution_action">, actor: Actor) {
    const tx = this.releases.store.tx;
    const key = fingerprint([actor.id, "distribution_action", d.slug, d.idempotencyKey]);
    const hash = fingerprint(d);
    const prior = tx.receipt(key);

    if (prior) {
      if (prior.fingerprint !== hash) {
        throw fail("Conflict", "Idempotency key reused with different input.");
      }

      return prior.result;
    } else {
      return await this.runDistributionAction(d.provider, d.action, d.revision, {
        key,
        hash,
      });
    }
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

    const created = await startUpload(this.env, input.slug, input);

    const raced = this.ctx.storage.sql
      .exec<DocumentRow>(
        "SELECT document FROM upload_sessions WHERE json_extract(document,'$.receipt')=?",
        receipt,
      )
      .toArray()[0];

    if (raced) {
      await this.env.PRIVATE.resumeMultipartUpload(created.key, created.uploadId).abort();
      const saved = Schema.decodeUnknownSync(TransferRecord)(JSON.parse(raced.document));

      if (saved.fingerprint !== hash) {
        throw fail("Conflict", "Upload idempotency key reused.");
      }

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
      expiresAt: Date.now() + 3_600_000,
    };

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
    return rpcAsync(() => this.previewImpl(key, actor));
  }
  private async previewImpl(key: string, actor: Actor) {
    const slug = this.show().slug;
    authorize(actor, "assets:preview", slug, Date.now());

    if (!new RegExp(`^uploads/${slug}/[a-f0-9-]{36}\\.(mp3|m4a|jpg|png)$`).test(key)) {
      throw fail("Forbidden", "Asset is outside this podcast.");
    }

    if (!(await this.env.PRIVATE.head(key)) && !(await this.env.PUBLIC.head(publicKey(key)))) {
      throw fail("NotFound", "Asset not found.");
    }

    const token = crypto.randomUUID() + crypto.randomUUID();
    const expiresAt = Date.now() + 300_000;
    this.ctx.storage.sql.exec("DELETE FROM preview_tokens WHERE expires_at<?", Date.now());
    this.ctx.storage.sql.exec(
      "INSERT INTO preview_tokens VALUES (?, ?, ?, ?)",
      tokenHash(token),
      key,
      actor.kind === "owner" ? "owner" : actor.id,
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
