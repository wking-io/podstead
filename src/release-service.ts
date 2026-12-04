import { Deferred, Effect, Exit, Fiber, Schema } from "effect";
import {
  ActorContext,
  Assets,
  Repository,
  Runtime,
  Scheduler,
  acceptRelease,
  cancelRelease,
  prepareRelease,
  publishDue,
  retryRelease,
  validate,
  saveEpisode,
  importEpisode,
  saveShow,
  transitionAcceptance,
  idlePublisherAlarm,
  transitionPublisherRun,
} from "@podstead/core";
import type { ReleaseAcceptance, AcceptanceState, PublisherRunState } from "@podstead/core";
import { fail, mediaKind, uploadKeyPattern } from "@podstead/contracts";
import type { Actor, Asset, DomainError, Input, Manifest, Show } from "@podstead/contracts";
import { releaseStore, storageError } from "@podstead/worker/storage/release-store";
import { publicKey } from "./model";
import { r2Limits, r2TimedOut, timedR2 } from "./r2-timeouts";
import type { R2Limits } from "./r2-timeouts";
import { renderFeed, renderPage } from "./render";
import type { PublishedEpisode } from "./render";

export class ReleaseService {
  readonly store;
  private acceptance: AcceptanceState = { kind: "idle" };
  private publisher: PublisherRunState = { kind: "idle" };
  constructor(
    readonly storage: DurableObjectStorage,
    readonly env: Env,
    readonly limits: R2Limits = r2Limits,
  ) {
    this.store = releaseStore(storage);
  }
  private provide<A>(
    effect: Effect.Effect<A, DomainError, Repository | Assets | Runtime | Scheduler | ActorContext>,
    actor: Actor,
  ) {
    return effect.pipe(
      Effect.provideService(ActorContext, actor),
      Effect.provideService(Repository, this.store.service),
      Effect.provideService(Runtime, { now: Date.now, id: () => crypto.randomUUID() }),
      Effect.provideService(Scheduler, {
        arm: (at) =>
          Effect.uninterruptible(
            Effect.tryPromise({ try: () => this.storage.setAlarm(at), catch: storageError }),
          ),
        sleep: this.sleepPublisher(),
      }),
      Effect.provideService(Assets, {
        verify: (asset, slug, kind) => this.verifyAsset(asset, slug, kind),
        promote: (asset) => this.promoteAsset(asset),
        publish: (show, episodes, manifest, at) =>
          this.publishArtifacts(show, episodes, manifest, at),
      }),
    );
  }
  private verifyAsset(asset: Asset, slug: string, kind: "audio" | "image" | "transcript") {
    return Effect.gen({ self: this }, function* () {
      yield* sameShowAsset(asset, slug);

      if (!uploadKeyPattern(slug).test(asset.key) || mediaKind(asset.type) !== kind) {
        return yield* Effect.fail(fail("Validation", "Invalid media for this podcast."));
      }

      const transfer = yield* Effect.try({
        try: () =>
          this.storage.sql
            .exec<{
              state: string;
            }>(
              "SELECT json_extract(document,'$.state') AS state FROM upload_sessions WHERE key=?",
              asset.key,
            )
            .toArray()[0],
        catch: storageError,
      });

      if (transfer && transfer.state !== "completed") {
        return yield* Effect.fail(
          fail(
            "Precondition",
            "Finish upload validation before attaching or releasing this asset.",
          ),
        );
      }

      const name = assetName(asset);

      const object =
        (yield* timedR2(`Checking private ${name}`, this.limits.lookupMs, () =>
          this.env.PRIVATE.head(asset.key),
        )) ??
        (yield* timedR2(`Checking public ${name}`, this.limits.lookupMs, () =>
          this.env.PUBLIC.head(publicKey(asset.key)),
        ));

      if (
        !object ||
        object.size !== asset.bytes ||
        object.httpMetadata?.contentType !== asset.type
      ) {
        return yield* Effect.fail(
          fail("Precondition", "Media upload is incomplete or its metadata does not match."),
        );
      }
    });
  }
  private promoteAsset(asset: Asset) {
    return Effect.gen({ self: this }, function* () {
      const key = publicKey(asset.key);
      const name = assetName(asset);

      const existing = yield* timedR2(`Checking public ${name}`, this.limits.lookupMs, () =>
        this.env.PUBLIC.head(key),
      );

      if (
        existing &&
        (existing.size !== asset.bytes || existing.httpMetadata?.contentType !== asset.type)
      ) {
        return yield* Effect.fail(
          fail(
            "Storage",
            "Public media metadata does not match the release. Restore the correct immutable object.",
          ),
        );
      }

      if (!existing) {
        yield* this.copyAsset(asset, key, name);
      }

      yield* Effect.try({
        try: () => this.storage.sql.exec("INSERT OR IGNORE INTO public_assets VALUES (?)", key),
        catch: storageError,
      });
    });
  }
  private copyAsset(asset: Asset, key: string, name: string) {
    return Effect.gen({ self: this }, function* () {
      const source = yield* Effect.acquireRelease(
        timedR2(`Opening private ${name}`, this.limits.lookupMs, () =>
          this.env.PRIVATE.get(asset.key),
        ),
        (source) =>
          source && !source.body.locked
            ? timedR2(`Closing private ${name}`, this.limits.lookupMs, () =>
                source.body.cancel(),
              ).pipe(Effect.ignore)
            : Effect.void,
      );

      if (!source) {
        return yield* Effect.fail(fail("Storage", "Source media is missing."));
      }

      if (source.size !== asset.bytes || source.httpMetadata?.contentType !== asset.type) {
        return yield* Effect.fail(
          fail("Storage", "Source media changed after release authorization."),
        );
      }

      const target = new FixedLengthStream(asset.bytes);

      const reader = yield* Effect.acquireRelease(
        Effect.sync(() => source.body.getReader()),
        (reader) =>
          timedR2(`Closing private ${name}`, this.limits.lookupMs, () => reader.cancel()).pipe(
            Effect.ignore,
          ),
      );

      const writer = yield* Effect.acquireRelease(
        Effect.sync(() => target.writable.getWriter()),
        (writer, exit) =>
          Exit.isFailure(exit)
            ? timedR2(`Closing public ${name}`, this.limits.lookupMs, () => writer.abort()).pipe(
                Effect.ignore,
              )
            : Effect.void,
      );

      const upload = yield* Effect.forkScoped(
        Effect.tryPromise({
          try: () =>
            this.env.PUBLIC.put(key, target.readable, {
              httpMetadata: {
                contentType: asset.type,
                cacheControl: "public, max-age=31536000, immutable",
              },
            }),
          catch: () => fail("Storage", `Writing public ${name} failed.`),
        }),
      );

      yield* copyChunks(reader, writer, name, this.limits.chunkMs);
      yield* Fiber.join(upload).pipe(
        Effect.timeoutOrElse({
          duration: this.limits.commitMs,
          orElse: () => Effect.fail(r2TimedOut(`Saving public ${name}`, this.limits.commitMs)),
        }),
      );
    }).pipe(Effect.scoped);
  }
  publishArtifacts(
    show: Show,
    episodes: ReadonlyArray<PublishedEpisode>,
    manifest: Manifest,
    at: string,
  ) {
    return Effect.gen({ self: this }, function* () {
      const prefix = `shows/${show.slug}`;
      const metadata = { cacheControl: "public, max-age=60, must-revalidate" };
      const startedAt = new Date(Date.now());

      for (const episode of episodes) {
        if (episode.markers.length) {
          yield* this.writePublic(
            `${prefix}/chapters/${episode.id}-${episode.revision}.json`,
            JSON.stringify({
              version: "1.2.0",
              chapters: episode.markers.map((m) => ({
                startTime: m.offset,
                title: m.title,
                url: m.url || undefined,
              })),
            }),
            {
              httpMetadata: {
                contentType: "application/json",
                cacheControl: "public, max-age=31536000, immutable",
              },
            },
          );
        }
      }

      if (show.publicPages) {
        yield* this.writePublic(
          `${prefix}/index.html`,
          renderPage(show, episodes, this.env.PUBLIC_BASE_URL),
          {
            httpMetadata: { ...metadata, contentType: "text/html; charset=utf-8" },
            onlyIf: { uploadedBefore: startedAt },
          },
        );
      }

      yield* this.writePublic(
        `${prefix}/feed.xml`,
        renderFeed(show, episodes, this.env.PUBLIC_BASE_URL, { manifest, at }),
        {
          httpMetadata: {
            ...metadata,
            contentType: "application/rss+xml; charset=utf-8",
          },
          customMetadata: {
            revision: String(manifest.generation),
            feedUrl: `${this.env.PUBLIC_BASE_URL.replace(/\/$/, "")}/${prefix}/feed.xml`,
            latestEpisodeId: episodes[0]?.id ?? "",
          },
          onlyIf: { uploadedBefore: startedAt },
        },
      );

      if (!show.publicPages) {
        yield* Effect.uninterruptible(
          timedR2(`Removing public ${prefix}/index.html`, this.limits.writeMs, () =>
            this.env.PUBLIC.delete(`${prefix}/index.html`),
          ),
        );
      }
    });
  }
  private writePublic(key: string, value: string, options: R2PutOptions) {
    return Effect.uninterruptible(
      timedR2(`Writing public ${key}`, this.limits.writeMs, () =>
        this.env.PUBLIC.put(key, value, options),
      ),
    ).pipe(
      Effect.flatMap((written) =>
        written
          ? Effect.void
          : Effect.fail(
              fail("Storage", `Public ${key} changed while this attempt was writing it.`),
            ),
      ),
    );
  }
  saveShow(input: Input<"save_podcast">, actor: Actor) {
    return this.provide(saveShow(input), actor);
  }
  saveEpisode(input: Input<"save_episode">, actor: Actor) {
    return this.provide(saveEpisode(input), actor);
  }
  importEpisode(input: Input<"import_episode">, actor: Actor) {
    return this.provide(importEpisode(input), actor);
  }
  prepare(input: Input<"prepare_release">, actor: Actor) {
    return this.provide(prepareRelease(input), actor);
  }
  accept(command: ReleaseAcceptance, actor: Actor) {
    return Effect.acquireUseRelease(
      Effect.sync(() => {
        const id = crypto.randomUUID();
        this.acceptance = transitionAcceptance(this.acceptance, { type: "started", id });

        return id;
      }),
      () => this.provide(acceptRelease(command), actor),
      (id) =>
        Effect.sync(() => {
          this.acceptance = transitionAcceptance(this.acceptance, { type: "finished", id });
        }),
    );
  }
  private sleepPublisher() {
    return Effect.uninterruptible(
      Effect.tryPromise({
        try: () => {
          const decision = idlePublisherAlarm(this.acceptance, Date.now());

          return decision.kind === "arm"
            ? this.storage.setAlarm(decision.at)
            : this.storage.deleteAlarm();
        },
        catch: storageError,
      }),
    );
  }
  cancel(input: Input<"cancel_release">, actor: Actor) {
    return this.provide(cancelRelease(input), actor);
  }
  retry(input: Input<"retry_release">, actor: Actor) {
    return this.provide(retryRelease(input), actor);
  }
  pending() {
    return this.store.tx.pendingReleases();
  }
  get(id: string) {
    const release = this.store.tx.release(id);

    if (!release) {
      throw fail("NotFound", "Release not found.");
    }

    return release;
  }
  list(after: string) {
    const rows = this.store.history(after);

    return { items: rows.slice(0, 50), next: rows.length > 50 ? rows[49].id : null };
  }
  episode(id: string) {
    const tx = this.store.tx;
    const working = tx.episode(id);

    if (!working) {
      throw fail("NotFound", "Episode not found.");
    }

    const ref = tx.manifest().episodes[id];

    return {
      working,
      released: ref ? tx.revision("episode", id, ref.revision) : null,
      publishedAt: ref?.publishedAt ?? null,
      pending: this.pending().filter((release) => release.episodeId === id),
    };
  }
  revision(input: Input<"get_revision">) {
    const tx = this.store.tx;

    const value =
      input.kind === "show"
        ? tx.revision("show", input.id, input.revision)
        : tx.revision("episode", input.id, input.revision);

    if (!value) {
      throw fail("NotFound", "Revision not found.");
    }

    return value;
  }
  validate(input: Input<"validate">) {
    const tx = this.store.tx;

    const episode = input.id
      ? input.revision
        ? tx.revision("episode", input.id, input.revision)
        : tx.episode(input.id)
      : undefined;

    if (input.id && !episode) {
      throw fail("NotFound", "Episode revision not found.");
    }

    return validate(tx.show(), episode ?? undefined);
  }
  alarm() {
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen({ self: this }, function* () {
        if (this.publisher.kind === "running") {
          return yield* restore(Deferred.await(this.publisher.completion));
        }

        const completion = yield* Deferred.make<void, Error>();
        this.publisher = transitionPublisherRun(this.publisher, { type: "started", completion });

        return yield* restore(this.runAlarm()).pipe(
          Effect.onExit((exit) =>
            Effect.sync(() => {
              this.publisher = transitionPublisherRun(this.publisher, { type: "finished" });
              Deferred.doneUnsafe(completion, exit);
            }),
          ),
        );
      }),
    );
  }
  private runAlarm() {
    return this.provide(publishDue, {
      id: "publisher",
      kind: "owner",
      source: "alarm",
      grants: [],
    });
  }
}

const assetNames = { audio: "audio", image: "artwork", transcript: "transcript" } as const;

function sameShowAsset(asset: Asset, slug: string) {
  const owner = /^uploads\/([^/]+)\//.exec(asset.key)?.[1];

  return owner && owner !== slug
    ? Effect.fail(
        fail(
          "Validation",
          `This ${assetNames[mediaKind(asset.type)]} belongs to another show (${owner}). Upload it to ${slug} and use the new asset.`,
        ),
      )
    : Effect.void;
}

function assetName(asset: Asset) {
  return `${assetNames[mediaKind(asset.type)]} ${asset.key}`;
}

function copyChunks(
  reader: ReadableStreamDefaultReader<unknown>,
  writer: WritableStreamDefaultWriter<Uint8Array>,
  name: string,
  chunkMs: number,
) {
  return Effect.gen(function* () {
    let chunk = yield* timedR2(`Reading private ${name}`, chunkMs, () => reader.read());

    while (!chunk.done) {
      const bytes = yield* Schema.decodeUnknownEffect(Schema.Uint8Array)(chunk.value).pipe(
        Effect.mapError(() => fail("Storage", `Reading private ${name} returned invalid data.`)),
      );

      yield* timedR2(`Writing public ${name}`, chunkMs, () => writer.write(bytes));
      chunk = yield* timedR2(`Reading private ${name}`, chunkMs, () => reader.read());
    }

    yield* timedR2(`Writing public ${name}`, chunkMs, () => writer.close());
  });
}
