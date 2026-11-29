import { Effect } from "effect";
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
  saveShow,
  isPendingRelease,
  transitionAcceptance,
  idlePublisherAlarm,
  transitionPublisherRun,
} from "@r2cast/core";
import type { ReleaseAcceptance, AcceptanceState, PublisherRunState } from "@r2cast/core";
import { fail } from "@r2cast/contracts";
import type { Actor, DomainError, Input } from "@r2cast/contracts";
import { releaseStore, storageError } from "@r2cast/worker/storage/release-store";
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
  private run<A>(
    effect: Effect.Effect<A, DomainError, Repository | Assets | Runtime | Scheduler | ActorContext>,
    actor: Actor,
  ) {
    const task = effect.pipe(
      Effect.provideService(ActorContext, actor),
      Effect.provideService(Repository, this.store.service),
      Effect.provideService(Runtime, { now: Date.now, id: () => crypto.randomUUID() }),
      Effect.provideService(Scheduler, {
        arm: (at) =>
          Effect.tryPromise({ try: () => this.storage.setAlarm(at), catch: storageError }),
        sleep: Effect.tryPromise({
          try: () => this.sleepPublisher(),
          catch: storageError,
        }),
      }),
      Effect.provideService(Assets, {
        verify: (asset, slug, kind) =>
          Effect.tryPromise({
            try: async () => {
              if (
                !new RegExp(`^uploads/${slug}/[a-f0-9-]{36}\\.(mp3|m4a|jpg|png)$`).test(
                  asset.key,
                ) ||
                !asset.type.startsWith(`${kind}/`)
              ) {
                throw fail("Validation", "Invalid media for this podcast.");
              }

              const transfer = this.storage.sql
                .exec<{ state: string }>(
                  "SELECT json_extract(document,'$.state') AS state FROM upload_sessions WHERE key=?",
                  asset.key,
                )
                .toArray()[0];

              if (transfer && transfer.state !== "completed") {
                throw fail(
                  "Precondition",
                  "Finish upload validation before attaching or releasing this asset.",
                );
              }

              const object =
                (await this.env.PRIVATE.head(asset.key)) ??
                (await this.env.PUBLIC.head(publicKey(asset.key)));

              if (
                !object ||
                object.size !== asset.bytes ||
                object.httpMetadata?.contentType !== asset.type
              ) {
                throw fail(
                  "Precondition",
                  "Media upload is incomplete or its metadata does not match.",
                );
              }
            },
            catch: storageError,
          }),
        promote: (asset) =>
          Effect.tryPromise({
            try: async () => {
              const key = publicKey(asset.key);
              const existing = await this.env.PUBLIC.head(key);

              if (
                existing &&
                (existing.size !== asset.bytes || existing.httpMetadata?.contentType !== asset.type)
              ) {
                throw fail(
                  "Storage",
                  "Public media metadata does not match the release. Restore the correct immutable object.",
                );
              }

              if (!existing) {
                const source = await this.env.PRIVATE.get(asset.key);

                if (!source) {
                  throw fail("Storage", "Source media is missing.");
                }

                if (
                  source.size !== asset.bytes ||
                  source.httpMetadata?.contentType !== asset.type
                ) {
                  throw fail("Storage", "Source media changed after release authorization.");
                }

                await this.env.PUBLIC.put(key, source.body, {
                  httpMetadata: {
                    contentType: asset.type,
                    cacheControl: "public, max-age=31536000, immutable",
                  },
                });
              }

              this.storage.sql.exec("INSERT OR IGNORE INTO public_assets VALUES (?)", key);
              // Keep originals. Deleting them before promotion is durably recorded
              // made old crash/retry paths fragile; retention is now explicit.
            },
            catch: storageError,
          }),
        publish: (show, episodes, generation, at) =>
          Effect.tryPromise({
            try: async () => {
              const prefix = `shows/${show.slug}`;
              const metadata = { cacheControl: "public, max-age=60, must-revalidate" };

              for (const episode of episodes) {
                if (episode.markers.length) {
                  await this.env.PUBLIC.put(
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
                await this.env.PUBLIC.put(
                  `${prefix}/index.html`,
                  renderPage(show, episodes, this.env.PUBLIC_BASE_URL),
                  { httpMetadata: { ...metadata, contentType: "text/html; charset=utf-8" } },
                );
              }

              await this.env.PUBLIC.put(
                `${prefix}/feed.xml`,
                renderFeed(show, episodes, this.env.PUBLIC_BASE_URL, new Date(at)),
                {
                  httpMetadata: { ...metadata, contentType: "application/rss+xml; charset=utf-8" },
                  customMetadata: {
                    revision: String(generation),
                    feedUrl: `${this.env.PUBLIC_BASE_URL.replace(/\/$/, "")}/${prefix}/feed.xml`,
                    latestEpisodeId: episodes[0]?.id ?? "",
                  },
                },
              );

              if (!show.publicPages) {
                await this.env.PUBLIC.delete(`${prefix}/index.html`);
              }
            },
            catch: storageError,
          }),
      }),
    );

    return Effect.runPromise(task);
  }
  saveShow(input: Input<"save_podcast">, actor: Actor) {
    return this.run(saveShow(input), actor);
  }
  saveEpisode(input: Input<"save_episode">, actor: Actor) {
    return this.run(saveEpisode(input), actor);
  }
  prepare(input: Input<"prepare_release">, actor: Actor) {
    return this.run(prepareRelease(input), actor);
  }
  async accept(command: ReleaseAcceptance, actor: Actor) {
    const id = crypto.randomUUID();
    this.acceptance = transitionAcceptance(this.acceptance, { type: "started", id });

    try {
      return await this.run(acceptRelease(command), actor);
    } finally {
      this.acceptance = transitionAcceptance(this.acceptance, { type: "finished", id });
    }
  }
  private sleepPublisher() {
    const decision = idlePublisherAlarm(this.acceptance, Date.now());

    return decision.kind === "arm"
      ? this.storage.setAlarm(decision.at)
      : this.storage.deleteAlarm();
  }
  cancel(input: Input<"cancel_release">, actor: Actor) {
    return this.run(cancelRelease(input), actor);
  }
  retry(input: Input<"retry_release">, actor: Actor) {
    return this.run(retryRelease(input), actor);
  }
  pending() {
    return this.store.tx.releases().filter(isPendingRelease);
  }
  get(id: string) {
    const release = this.store.tx.release(id);

    if (!release) {
      throw fail("NotFound", "Release not found.");
    }

    return release;
  }
  list(after: string) {
    const rows = this.store.tx
      .releases()
      .filter((release) => release.id > after)
      .slice(0, 51);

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
  async migrate() {
    await reconcileLegacy(this.storage, this.env, this.store.tx);
  }
  alarm(): Promise<void> {
    if (this.publisher.kind === "running") {
      return this.publisher.completion;
    }

    const completion = this.runAlarm().finally(() => {
      this.publisher = transitionPublisherRun(this.publisher, { type: "finished" });
    });

    this.publisher = transitionPublisherRun(this.publisher, { type: "started", completion });

    return completion;
  }
  private async runAlarm() {
    await this.migrate();
    await this.run(publishDue, { id: "publisher", kind: "owner", source: "alarm", grants: [] });
  }
}
