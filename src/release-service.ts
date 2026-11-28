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
  saveEpisode,
  saveShow,
  validate,
} from "@r2cast/core";
import {
  decode,
  fail,
  type Actor,
  type DomainError,
  type Episode,
  type Input,
  type Operation,
} from "@r2cast/contracts";
import { releaseStore, storageError } from "@r2cast/worker/storage/release-store";
import { publicKey } from "./model";
import { renderFeed, renderPage } from "./render";
import { reconcileLegacy } from "./migration";

export class ReleaseService {
  readonly store;
  private accepting = 0;
  constructor(
    readonly storage: DurableObjectStorage,
    readonly env: Env,
  ) {
    this.store = releaseStore(storage);
  }
  run<A>(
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
          try: () =>
            this.accepting ? this.storage.setAlarm(Date.now() + 1000) : this.storage.deleteAlarm(),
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
              )
                throw fail("Validation", "Invalid media for this podcast.");
              const transfer = this.storage.sql
                .exec<{ state: string }>(
                  "SELECT json_extract(document,'$.state') AS state FROM upload_sessions WHERE key=?",
                  asset.key,
                )
                .toArray()[0];
              if (transfer && transfer.state !== "completed")
                throw fail(
                  "Precondition",
                  "Finish upload validation before attaching or releasing this asset.",
                );
              const object =
                (await this.env.PRIVATE.head(asset.key)) ??
                (await this.env.PUBLIC.head(publicKey(asset.key)));
              if (
                !object ||
                object.size !== asset.bytes ||
                object.httpMetadata?.contentType !== asset.type
              )
                throw fail(
                  "Precondition",
                  "Media upload is incomplete or its metadata does not match.",
                );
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
              )
                throw fail(
                  "Storage",
                  "Public media metadata does not match the release. Restore the correct immutable object.",
                );
              if (!existing) {
                const source = await this.env.PRIVATE.get(asset.key);
                if (!source) throw fail("Storage", "Source media is missing.");
                if (source.size !== asset.bytes || source.httpMetadata?.contentType !== asset.type)
                  throw fail("Storage", "Source media changed after release authorization.");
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
              for (const episode of episodes)
                if (episode.markers.length)
                  await this.env.PUBLIC.put(
                    `${prefix}/chapters/${episode.id}-${episode.revision}.json`,
                    JSON.stringify({
                      version: "1.2.0",
                      chapters: episode.markers.map((m) => ({
                        startTime: m.offset,
                        title: m.title,
                        ...(m.url ? { url: m.url } : {}),
                      })),
                    }),
                    {
                      httpMetadata: {
                        contentType: "application/json",
                        cacheControl: "public, max-age=31536000, immutable",
                      },
                    },
                  );
              if (show.publicPages)
                await this.env.PUBLIC.put(
                  `${prefix}/index.html`,
                  renderPage(show, episodes, this.env.PUBLIC_BASE_URL),
                  { httpMetadata: { ...metadata, contentType: "text/html; charset=utf-8" } },
                );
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
              if (!show.publicPages) await this.env.PUBLIC.delete(`${prefix}/index.html`);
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
  async accept(
    input: Input<"publish_release"> | Input<"schedule_release">,
    actor: Actor,
    scheduled: boolean,
  ) {
    // An idle publisher must not delete the wakeup between acceptance's durable
    // alarm write and its transaction. Both requests share this DO instance.
    this.accepting++;
    try {
      return await this.run(acceptRelease(input, scheduled), actor);
    } finally {
      this.accepting--;
    }
  }
  cancel(input: Input<"cancel_release">, actor: Actor) {
    return this.run(cancelRelease(input), actor);
  }
  async migrate() {
    await reconcileLegacy(this.storage, this.env, this.store.tx);
  }
  async alarm() {
    await this.migrate();
    if (
      this.storage.sql
        .exec("SELECT id FROM migration_notes WHERE id=1 AND json_extract(document, '$.blocked')=1")
        .toArray().length
    ) {
      await this.storage.deleteAlarm();
      return;
    }
    return this.run(publishDue, { id: "publisher", kind: "owner", source: "alarm", grants: [] });
  }
}
