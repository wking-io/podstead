import { DurableObject } from "cloudflare:workers";
import { Effect, Schema, Semaphore } from "effect";
import {
  DomainError,
  Episode as EpisodeContract,
  ShowInput,
  decodeCommand,
  fail,
  operations,
} from "@podstead/contracts";
import type { Actor, Command, Input, Manifest, Operation } from "@podstead/contracts";
import { authorize, fingerprint } from "@podstead/core";
import type { PendingRelease } from "@podstead/core";
import { recordRevision } from "@podstead/worker/storage/revisions";
import { DistributionService } from "./distribution-service";
import { integrationError } from "./errors";
import { tokenHash } from "./grants";
import { publicUrl, readiness } from "./model";
import type { Publication, Show } from "./model";
import { ReleaseService } from "./release-service";
import { restorePodcast, sealRestore, stageRestore } from "./restore";
import { rpcAsync, rpcSync } from "./rpc";
import type { TransferEvent, TransferOperation } from "./transfer-state";
import { TransferStore } from "./transfer-store";

export { Directory } from "./directory";

export type { Transfer } from "./transfer-state";

type DocumentRow = { document: string };

export class Podcast extends DurableObject<Env> {
  private readonly restoreLock = Semaphore.makeUnsafe(1);
  private releases: ReleaseService;
  private transfers: TransferStore;
  private distribution: DistributionService;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.releases = new ReleaseService(ctx.storage, env);
    this.transfers = new TransferStore(
      ctx.storage,
      () => this.env,
      () => this.show().slug,
    );
    this.distribution = new DistributionService(
      ctx.storage,
      () => this.env,
      this.releases,
      () => this.show(),
      () => this.publication(),
    );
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
    return this.releases.store.tx.show();
  }
  private publication(
    manifest: Manifest = this.releases.store.tx.manifest(),
    pending: ReadonlyArray<PendingRelease> = this.releases.pending(),
  ): Publication {
    return {
      revision: manifest.generation,
      publishedRevision: manifest.generation > 0 ? manifest.generation : -1,
      lastPublishedAt: this.releases.store.lastPublishedAt(),
      error: pending.find((r) => r.error)?.error ?? null,
    };
  }
  private readEpisodes(after: string) {
    const rows = this.ctx.storage.sql
      .exec<DocumentRow & { id: string }>(
        "SELECT id, document FROM episodes WHERE id > ? ORDER BY id LIMIT 51",
        after,
      )
      .toArray();

    const episodes = rows
      .slice(0, 50)
      .map((row) => Schema.decodeUnknownSync(EpisodeContract)(JSON.parse(row.document)));

    return {
      episodes,
      next: rows.length > 50 ? (episodes.at(-1)?.id ?? null) : null,
    };
  }
  snapshot(after = "") {
    const { episodes, next } = this.readEpisodes(after);
    const manifest = this.releases.store.tx.manifest();
    const pending = this.releases.pending();
    const show = this.show();

    const stats = {
      total: this.ctx.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM episodes").one().n,
      live: Object.keys(manifest.episodes).length,
      scheduled: pending.filter((r) => r.status === "scheduled").length,
    };

    return {
      show,
      episodes,
      next,
      stats,
      publication: this.publication(manifest, pending),
      readiness: readiness(show),
      publicBaseUrl: this.env.PUBLIC_BASE_URL,
      distribution: this.distribution.records(),
    };
  }
  saveDistribution(providerInput: string, input: Schema.Json, expectedRevision: number) {
    return this.distribution.save(providerInput, input, expectedRevision);
  }
  runDistributionAction(
    providerInput: string,
    action: "submit" | "check",
    expectedRevision: number,
    receipt?: { key: string; hash: string },
  ) {
    return Effect.runPromise(
      this.distribution.runAction(providerInput, action, expectedRevision, receipt),
    );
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
            try: () => ({
              ...this.releases.get(command.input.releaseId),
              feedUrl: publicUrl(this.env.PUBLIC_BASE_URL, this.show().slug, "feed.xml"),
            }),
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
          return yield* this.distribution.snapshot();
        case "save_distribution":
          return yield* Effect.try({
            try: () => this.distribution.saveCommand(command.input, actor),
            catch: integrationError,
          });
        case "distribution_action":
          return yield* this.distribution.actionCommand(command.input, actor);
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
          this.distribution.records(),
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
    const tx = this.releases.store.tx;
    const show = this.show();
    const manifest = tx.manifest();
    const { episodes, next } = this.readEpisodes(d.after);

    return {
      show,
      episodes,
      next,
      manifest,
      releasedShow: manifest.show ? tx.revision("show", show.slug, manifest.show) : null,
      releases: this.releases.pending(),
      feedUrl: publicUrl(this.env.PUBLIC_BASE_URL, show.slug, "feed.xml"),
    };
  }
  prepareTransfer(input: Input<"prepare_upload">, actor: Actor) {
    return rpcAsync(this.transfers.prepare(input, actor));
  }
  transferAccess(key: string, uploadId: string, token: string) {
    return this.transfers.access(key, uploadId, token);
  }
  transfer(key: string, uploadId: string, actor: Actor) {
    return rpcSync(() => this.transfers.get(key, uploadId, actor));
  }
  beginTransfer(key: string, uploadId: string, actor: Actor, operation: TransferOperation) {
    return rpcSync(() => this.transfers.begin(key, uploadId, actor, operation));
  }
  finishTransfer(key: string, uploadId: string, actor: Actor, id: string, event: TransferEvent) {
    return rpcSync(() => this.transfers.finish(key, uploadId, actor, id, event));
  }
  preview(key: string, actor: Actor) {
    return rpcAsync(this.transfers.preview(key, actor));
  }
  previewAccess(token: string) {
    return this.transfers.previewAccess(token);
  }
  stageRestore(input: Input<"stage_restore">, actor: Actor) {
    return rpcSync(() => {
      if (actor.kind !== "owner") {
        throw fail("Forbidden", "Only the owner can stage a backup.");
      }

      return stageRestore(
        this.ctx.storage,
        Schema.decodeUnknownSync(operations.stage_restore.input)(input),
      );
    });
  }
  sealRestore(
    slug: string,
    archive: Exclude<Input<"restore_podcast">["ndjson"], string>,
    actor: Actor,
  ) {
    return rpcSync(() => {
      if (actor.kind !== "owner") {
        throw fail("Forbidden", "Only the owner can seal a backup.");
      }

      return sealRestore(this.ctx.storage, slug, archive);
    });
  }
  resumeRestoredReleases(actor: Actor) {
    return rpcAsync(
      actor.kind === "owner"
        ? this.releases.restoreAlarm()
        : Effect.fail(fail("Forbidden", "Only the owner can resume a restore.")),
    );
  }
  restore(input: Input<"restore_podcast">, actor: Actor, digest: string) {
    return Effect.runPromise(
      Effect.gen({ self: this }, function* () {
        if (actor.kind !== "owner") {
          return yield* Effect.fail(fail("Forbidden", "Only the owner can restore a podcast."));
        }

        const decoded = yield* Effect.try({
          try: () => Schema.decodeUnknownSync(operations.restore_podcast.input)(input),
          catch: integrationError,
        });

        return yield* restorePodcast(
          this.ctx.storage,
          this.env,
          this.releases,
          decoded,
          digest,
        ).pipe(this.restoreLock.withPermits(1));
      }).pipe(
        Effect.match({
          onSuccess: (value) => ({ ok: true as const, value }),
          onFailure: commandFailure,
        }),
      ),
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

  return {
    ok: false as const,
    error: {
      code: "Storage" as const,
      message: "Operation failed. Retry with the same idempotency key.",
      retryable: true,
    },
  };
}
