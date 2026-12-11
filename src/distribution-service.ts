import { Effect, Schema } from "effect";
import {
  DistributionRecord as DistributionRecordSchema,
  DomainError,
  fail,
} from "@podstead/contracts";
import type { Actor, Input } from "@podstead/contracts";
import { fingerprint } from "@podstead/core";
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
import { integrationError } from "./errors";
import type { Publication, Show } from "./model";
import type { ReleaseService } from "./release-service";
import type { PublishedEpisode } from "./render";

type DocumentRow = { document: string };

type DistributionReceipt = { key: string; hash: string };

export class DistributionService {
  constructor(
    private readonly storage: DurableObjectStorage,
    private readonly getEnv: () => Env,
    private readonly releases: ReleaseService,
    private readonly getShow: () => Show,
    private readonly getPublication: () => Publication,
  ) {}
  record(provider: Provider): DistributionRecord {
    const row = this.storage.sql
      .exec<DocumentRow>("SELECT document FROM distribution WHERE provider=?", provider)
      .toArray()[0];

    return row
      ? Schema.decodeUnknownSync(DistributionRecordSchema)(JSON.parse(row.document))
      : emptyDistribution(provider);
  }
  records() {
    return providerSchema.literals.map((provider) => this.record(provider));
  }
  private store(record: DistributionRecord) {
    this.storage.sql.exec(
      "INSERT INTO distribution VALUES (?, ?) ON CONFLICT(provider) DO UPDATE SET document=excluded.document",
      record.provider,
      JSON.stringify(record),
    );

    return record;
  }
  private latestPublished(): PublishedEpisode | null {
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
  snapshot() {
    return Effect.gen({ self: this }, function* () {
      const manifest = yield* Effect.try({
        try: () => this.releases.store.tx.manifest(),
        catch: integrationError,
      });

      const show = yield* Effect.try({
        try: () =>
          manifest.show
            ? this.releases.store.tx.revision("show", this.getShow().slug, manifest.show)
            : this.getShow(),
        catch: integrationError,
      });

      if (!show) {
        return yield* Effect.fail(fail("Storage", "Released show revision is missing."));
      }

      const publication = yield* Effect.try({
        try: () => this.getPublication(),
        catch: integrationError,
      });

      const env = this.getEnv();

      const report = yield* checkDistribution(
        env,
        show,
        publication,
        yield* Effect.try({ try: () => this.latestPublished(), catch: integrationError }),
      );

      if (
        publication.revision !==
        (yield* Effect.try({ try: () => this.getPublication(), catch: integrationError })).revision
      ) {
        return yield* Effect.fail(
          fail("Conflict", "Podcast changed during the readiness check. Refresh and try again."),
        );
      }

      return {
        ...report,
        title: show.title,
        ownerEmail: show.email,
        providers: providers(report.feedUrl, !!podcastIndexCredentials(env)).map((provider) => ({
          ...provider,
          record: this.record(provider.id),
        })),
      };
    });
  }
  save(providerInput: string, input: Schema.Json, expectedRevision: number) {
    const provider = Schema.decodeUnknownSync(providerSchema)(providerInput);

    const data = Schema.decodeUnknownSync(distributionUpdateSchema)(input, {
      onExcessProperty: "error",
    });

    if (!validListingUrl(provider, data.listingUrl)) {
      throw fail("Validation", "Use this directory's HTTPS podcast listening link.");
    }

    if (data.status === "listed" && !data.listingUrl) {
      throw fail("Validation", "Add the listening link before marking the show as listed.");
    }

    const previous = this.record(provider);
    const feedUrl = `${this.getEnv().PUBLIC_BASE_URL.replace(/\/$/, "")}/shows/${this.getShow().slug}/feed.xml`;

    return this.store(
      transitionDistribution(
        previous,
        { kind: "save", input: data, revision: expectedRevision, feedUrl },
        Date.now(),
      ),
    );
  }
  runAction(
    providerInput: string,
    action: "submit" | "check",
    expectedRevision: number,
    receipt?: DistributionReceipt,
  ) {
    return Effect.gen({ self: this }, function* () {
      const provider = yield* Effect.try({
        try: () => Schema.decodeUnknownSync(providerSchema)(providerInput),
        catch: integrationError,
      });

      if (provider !== "podcast_index") {
        return yield* Effect.fail(
          fail("Validation", "This directory requires the owner's guided submission flow."),
        );
      }

      if (!podcastIndexCredentials(this.getEnv())) {
        return yield* Effect.fail(
          fail(
            "Validation",
            "Configure Podcast Index credentials first. See https://podstead.wking.dev/docs/reference/distribution/.",
          ),
        );
      }

      const report = yield* this.snapshot();

      if (action === "submit" && !report.ready) {
        return yield* Effect.fail(
          fail("Validation", "Complete the feed readiness checks before submitting."),
        );
      }

      const previous = yield* Effect.try({
        try: () => this.record(provider),
        catch: integrationError,
      });

      const next = yield* Effect.try({
        try: () =>
          transitionDistribution(
            previous,
            { kind: "request", revision: expectedRevision, action, feedUrl: report.feedUrl },
            Date.now(),
          ),
        catch: integrationError,
      });

      if (next === previous) {
        return yield* Effect.try({
          try: () => this.remember(previous, receipt),
          catch: integrationError,
        });
      }

      const pending = yield* Effect.try({
        try: () => this.persist(next, receipt),
        catch: integrationError,
      });

      return yield* this.request(action, pending, receipt);
    });
  }
  saveCommand(d: Input<"save_distribution">, actor: Actor) {
    const tx = this.releases.store.tx;

    return this.storage.transactionSync(() => {
      const key = fingerprint([actor.id, "save_distribution", d.slug, d.idempotencyKey]);
      const hash = fingerprint(d);
      const prior = tx.receipt(key, "save_distribution");

      if (prior) {
        if (prior.fingerprint !== hash) {
          throw fail("Conflict", "Idempotency key reused with different input.");
        }

        return prior.result;
      }

      const result = this.save(d.provider, d.record, d.revision);
      tx.saveReceipt(key, hash, result);

      return result;
    });
  }
  actionCommand(d: Input<"distribution_action">, actor: Actor) {
    return Effect.gen({ self: this }, function* () {
      const tx = this.releases.store.tx;
      const key = fingerprint([actor.id, "distribution_action", d.slug, d.idempotencyKey]);
      const hash = fingerprint(d);
      const prior = tx.receipt(key, "distribution_action");

      if (prior) {
        if (prior.fingerprint !== hash) {
          return yield* Effect.fail(
            fail("Conflict", "Idempotency key reused with different input."),
          );
        }

        return prior.result;
      }

      return yield* this.runAction(d.provider, d.action, d.revision, { key, hash });
    });
  }
  private remember(record: DistributionRecord, receipt?: DistributionReceipt) {
    if (receipt) {
      this.storage.sql.exec(
        "INSERT INTO command_receipts VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET document=excluded.document",
        receipt.key,
        receipt.hash,
        JSON.stringify(record),
      );
    }

    return record;
  }
  private persist(record: DistributionRecord, receipt?: DistributionReceipt) {
    return this.storage.transactionSync(() => this.remember(this.store(record), receipt));
  }
  private request(
    action: "submit" | "check",
    pending: DistributionRecord,
    receipt?: DistributionReceipt,
  ) {
    const env = this.getEnv();

    const request: Effect.Effect<Pick<DistributionRecord, "status" | "listingUrl"> | null, Error> =
      action === "submit"
        ? submitToPodcastIndex(env, pending.feedUrl)
        : checkPodcastIndex(env, pending.feedUrl);

    return request.pipe(
      Effect.matchEffect({
        onSuccess: (result) =>
          Effect.try({
            try: () =>
              this.persist(
                transitionDistribution(
                  this.record(pending.provider),
                  { kind: "received", revision: pending.revision, action, result },
                  Date.now(),
                ),
                receipt,
              ),
            catch: integrationError,
          }),
        onFailure: (error) =>
          Effect.try({
            try: () =>
              this.persist(
                transitionDistribution(
                  this.record(pending.provider),
                  {
                    kind: "failed",
                    revision: pending.revision,
                    action,
                    message:
                      error instanceof DomainError
                        ? error.message
                        : "The directory request could not be confirmed. Check listing before retrying.",
                  },
                  Date.now(),
                ),
                receipt,
              ),
            catch: integrationError,
          }),
      }),
    );
  }
}
