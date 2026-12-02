import { Deferred, Effect } from "effect";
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
import { fail } from "@podstead/contracts";
import type { Actor, DomainError, Input } from "@podstead/contracts";
import { releaseStore, storageError } from "@podstead/worker/storage/release-store";
import { publicKey } from "./model";
import { renderFeed, renderPage } from "./render";
import { reconcileLegacy } from "./migration";

export class ReleaseService {
  readonly store;
  private acceptance: AcceptanceState = { kind: "idle" };
  private publisher: PublisherRunState = { kind: "idle" };
  constructor(
    readonly storage: DurableObjectStorage,
    readonly env: Env,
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
        verify: (asset, slug, kind) =>
          Effect.gen({ self: this }, function* () {
            if (
              !new RegExp(`^uploads/${slug}/[a-f0-9-]{36}\\.(mp3|m4a|jpg|png)$`).test(asset.key) ||
              !asset.type.startsWith(`${kind}/`)
            ) {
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

            const object =
              (yield* Effect.tryPromise({
                try: () => this.env.PRIVATE.head(asset.key),
                catch: storageError,
              })) ??
              (yield* Effect.tryPromise({
                try: () => this.env.PUBLIC.head(publicKey(asset.key)),
                catch: storageError,
              }));

            if (
              !object ||
              object.size !== asset.bytes ||
              object.httpMetadata?.contentType !== asset.type
            ) {
              return yield* Effect.fail(
                fail("Precondition", "Media upload is incomplete or its metadata does not match."),
              );
            }
          }),
        promote: (asset) =>
          Effect.gen({ self: this }, function* () {
            const key = publicKey(asset.key);

            const existing = yield* Effect.tryPromise({
              try: () => this.env.PUBLIC.head(key),
              catch: storageError,
            });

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
              const source = yield* Effect.acquireRelease(
                Effect.tryPromise({
                  try: () => this.env.PRIVATE.get(asset.key),
                  catch: storageError,
                }),
                (source) =>
                  source
                    ? Effect.tryPromise({
                        try: () => source.body.cancel(),
                        catch: storageError,
                      }).pipe(Effect.ignore)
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

              yield* Effect.uninterruptible(
                Effect.tryPromise({
                  try: () =>
                    this.env.PUBLIC.put(key, source.body, {
                      httpMetadata: {
                        contentType: asset.type,
                        cacheControl: "public, max-age=31536000, immutable",
                      },
                    }),
                  catch: storageError,
                }),
              );
            }

            yield* Effect.try({
              try: () =>
                this.storage.sql.exec("INSERT OR IGNORE INTO public_assets VALUES (?)", key),
              catch: storageError,
            });
          }).pipe(Effect.scoped),
        publish: (show, episodes, generation, at) =>
          Effect.gen({ self: this }, function* () {
            const prefix = `shows/${show.slug}`;
            const metadata = { cacheControl: "public, max-age=60, must-revalidate" };

            for (const episode of episodes) {
              if (episode.markers.length) {
                yield* Effect.uninterruptible(
                  Effect.tryPromise({
                    try: () =>
                      this.env.PUBLIC.put(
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
                      ),
                    catch: storageError,
                  }),
                );
              }
            }

            if (show.publicPages) {
              yield* Effect.uninterruptible(
                Effect.tryPromise({
                  try: () =>
                    this.env.PUBLIC.put(
                      `${prefix}/index.html`,
                      renderPage(show, episodes, this.env.PUBLIC_BASE_URL),
                      { httpMetadata: { ...metadata, contentType: "text/html; charset=utf-8" } },
                    ),
                  catch: storageError,
                }),
              );
            }

            yield* Effect.uninterruptible(
              Effect.tryPromise({
                try: () =>
                  this.env.PUBLIC.put(
                    `${prefix}/feed.xml`,
                    renderFeed(show, episodes, this.env.PUBLIC_BASE_URL, new Date(at)),
                    {
                      httpMetadata: {
                        ...metadata,
                        contentType: "application/rss+xml; charset=utf-8",
                      },
                      customMetadata: {
                        revision: String(generation),
                        feedUrl: `${this.env.PUBLIC_BASE_URL.replace(/\/$/, "")}/${prefix}/feed.xml`,
                        latestEpisodeId: episodes[0]?.id ?? "",
                      },
                    },
                  ),
                catch: storageError,
              }),
            );

            if (!show.publicPages) {
              yield* Effect.uninterruptible(
                Effect.tryPromise({
                  try: () => this.env.PUBLIC.delete(`${prefix}/index.html`),
                  catch: storageError,
                }),
              );
            }
          }),
      }),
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
  podcast() {
    const tx = this.store.tx;
    const show = tx.show();
    const manifest = tx.manifest();

    return {
      show,
      manifest,
      releasedShow: manifest.show ? tx.revision("show", show.slug, manifest.show) : null,
      releases: this.pending(),
    };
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
  migrate() {
    return reconcileLegacy(this.storage, this.env, this.store.tx);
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
    return this.migrate().pipe(
      Effect.andThen(
        this.provide(publishDue, {
          id: "publisher",
          kind: "owner",
          source: "alarm",
          grants: [],
        }),
      ),
    );
  }
}
