import { Context, Effect, Schema } from "effect";
import { fail, DomainError, Episode, ReleaseSchema, Show } from "@r2cast/contracts";
import type {
  Actor,
  Asset,
  Capability,
  EpisodeInput,
  Input,
  Manifest,
  Release,
  ValidationReport,
} from "@r2cast/contracts";

export type Audit = {
  actor: string;
  source: string;
  operation: string;
  resource: string;
  time: string;
  before: number | null;
  after: number | null;
  releaseId: string | null;
};

export interface Transaction {
  nextRevision(kind: "show" | "episode", id: string): number;
  show(): Show;
  saveShow(show: Show): void;
  episode(id: string): Episode | null;
  saveEpisode(episode: Episode): void;
  revision(kind: "show", id: string, revision: number): Show | null;
  revision(kind: "episode", id: string, revision: number): Episode | null;
  manifest(): Manifest;
  saveManifest(manifest: Manifest): void;
  release(id: string): Release | null;
  releases(): Array<Release>;
  saveRelease(release: Release): void;
  receipt(key: string): { fingerprint: string; result: Schema.Json } | null;
  saveReceipt(key: string, fingerprint: string, result: Schema.Json): void;
  audit(record: Audit): void;
}

export class Repository extends Context.Service<
  Repository,
  {
    transaction: <A>(f: (tx: Transaction) => A) => Effect.Effect<A, DomainError>;
  }
>()("r2cast/Repository") {}

export class Assets extends Context.Service<
  Assets,
  {
    verify: (
      asset: Asset,
      slug: string,
      kind: "audio" | "image",
    ) => Effect.Effect<void, DomainError>;
    promote: (asset: Asset) => Effect.Effect<void, DomainError>;
    publish: (
      show: Show,
      episodes: ReadonlyArray<Episode & { publishAt: string }>,
      generation: number,
      at: string,
    ) => Effect.Effect<void, DomainError>;
  }
>()("r2cast/Assets") {}

export class Scheduler extends Context.Service<
  Scheduler,
  { arm: (at: number) => Effect.Effect<void, DomainError>; sleep: Effect.Effect<void, DomainError> }
>()("r2cast/Scheduler") {}

export class ActorContext extends Context.Service<ActorContext, Actor>()("r2cast/Actor") {}

export class Runtime extends Context.Service<Runtime, { now: () => number; id: () => string }>()(
  "r2cast/Runtime",
) {}

export function allowed(
  actor: Actor,
  capability: Capability,
  slug: string | undefined,
  now: number,
) {
  return (
    actor.kind === "owner" ||
    actor.grants.some(
      (g) =>
        !g.revokedAt &&
        (!g.expiresAt || Date.parse(g.expiresAt) > now) &&
        g.capabilities.includes(capability) &&
        (capability === "podcasts:create" || slug === undefined || g.shows.includes(slug)),
    )
  );
}

export function authorize(
  actor: Actor,
  capability: Capability,
  slug: string | undefined,
  now: number,
) {
  if (!allowed(actor, capability, slug, now)) {
    throw fail(
      "Forbidden",
      `Requires ${capability}${slug ? ` for ${slug}` : ""}. Ask the owner to grant this capability.`,
    );
  }
}

export function validate(show: Show, episode?: Episode): ValidationReport {
  const checks: Array<ValidationReport["checks"][number]> = [];

  const missing = (id: string, path: string, value: string | Asset | null, message: string) => {
    if (!value) {
      checks.push({
        id,
        path,
        severity: "error",
        message,
        remediation: `Save a working revision with ${path}, then prepare a new release.`,
      });
    }
  };

  missing("show.description", "description", show.description, "Add a show description.");
  missing("show.author", "author", show.author, "Add an author.");
  missing("show.email", "email", show.email, "Add an owner email.");
  missing("show.cover", "cover", show.cover, "Upload square artwork.");

  if (episode) {
    missing("episode.audio", "audio", episode.audio, "Upload finished MP3 or M4A audio.");
  }

  return { valid: !checks.length, checks };
}

export function validateMarkers(episode: EpisodeInput) {
  if (episode.markers.length && !episode.audio) {
    throw fail("Validation", "Markers require an audio asset.");
  }

  const seen = new Set<string>();
  let previous = -1;

  for (const marker of episode.markers) {
    if (seen.has(marker.id) || marker.offset <= previous) {
      throw fail(
        "Validation",
        "Marker IDs and offsets must be unique and offsets strictly increasing.",
      );
    }

    if (episode.duration > 0 && marker.offset >= episode.duration) {
      throw fail("Validation", "Markers must fall within the audio duration.");
    }

    if (marker.url) {
      const url = new URL(marker.url);

      if (url.protocol !== "https:" || url.username || url.password) {
        throw fail("Validation", "Marker links require HTTPS without credentials.");
      }
    }

    seen.add(marker.id);
    previous = marker.offset;
  }
}

export function fingerprint(value: Schema.Json): string {
  if (Array.isArray(value)) {
    return `[${value.map(fingerprint).join(",")}]`;
  }

  if (Schema.is(Schema.JsonObject)(value)) {
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${fingerprint(v)}`)
      .join(",")}}`;
  }

  return JSON.stringify(value) ?? "null";
}

const required = <T>(value: T | null, message: string): T => {
  if (value === null) {
    throw fail("NotFound", message);
  }

  return value;
};

function mutationReceipt<A extends Schema.Json>(
  tx: Transaction,
  actor: Actor,
  operation: string,
  input: { slug: string; idempotencyKey: string },
  resultSchema: Schema.Codec<A>,
) {
  const key = fingerprint([actor.id, operation, input.slug, input.idempotencyKey]);
  const hash = fingerprint(input);
  const prior = tx.receipt(key);

  if (prior && prior.fingerprint !== hash) {
    throw fail("Conflict", "Idempotency key was already used with different input.");
  }

  return {
    key,
    hash,
    replay: prior ? { result: Schema.decodeUnknownSync(resultSchema)(prior.result) } : null,
  };
}

function mutate<A extends Schema.Json>(
  operation: string,
  capability: Capability,
  input: { slug: string; idempotencyKey: string },
  resultSchema: Schema.Codec<A>,
  f: (tx: Transaction, actor: Actor, now: string, id: () => string) => A,
) {
  return Effect.gen(function* () {
    const actor = yield* ActorContext;
    const runtime = yield* Runtime;
    const repository = yield* Repository;

    return yield* repository.transaction((tx) => {
      authorize(actor, capability, input.slug, runtime.now());
      const receipt = mutationReceipt(tx, actor, operation, input, resultSchema);

      if (receipt.replay) {
        return receipt.replay.result;
      }

      const result = f(tx, actor, new Date(runtime.now()).toISOString(), runtime.id);
      tx.saveReceipt(receipt.key, receipt.hash, result);

      return result;
    });
  });
}

export function saveShow(input: Input<"save_podcast">) {
  return Effect.gen(function* () {
    const actor = yield* ActorContext;
    const runtime = yield* Runtime;
    yield* Effect.try({
      try: () => authorize(actor, "drafts:write", input.slug, runtime.now()),
      catch: (cause) => {
        if (cause instanceof DomainError) {
          return cause;
        }

        throw cause;
      },
    });
    const assets = yield* Assets;

    if (input.show.cover) {
      yield* assets.verify(input.show.cover, input.slug, "image");
    }

    return yield* mutate("save_podcast", "drafts:write", input, Show, (tx, a, now) => {
      const previous = tx.show();

      if (previous.revision !== input.revision) {
        throw fail("Conflict", "Show changed. Reload and merge your edits.");
      }

      const show = {
        ...input.show,
        slug: input.slug,
        revision: tx.nextRevision("show", input.slug),
      };

      tx.saveShow(show);
      tx.audit({
        actor: a.id,
        source: a.source,
        operation: "save_podcast",
        resource: input.slug,
        time: now,
        before: previous.revision,
        after: show.revision,
        releaseId: null,
      });

      return show;
    });
  });
}

function workingEpisode(
  input: Input<"save_episode">,
  previous: Episode | null,
  revision: number,
  now: string,
): Episode {
  const changedAudio = !!previous && previous.audio?.key !== input.episode.audio?.key;

  const data = {
    ...input.episode,
    markers: changedAudio && !input.carryMarkers ? [] : input.episode.markers,
  };

  validateMarkers(data);

  return {
    ...data,
    id: input.id,
    guid: previous?.guid ?? `urn:uuid:${input.id}`,
    revision,
    createdAt: previous?.createdAt ?? now,
  };
}

export function saveEpisode(input: Input<"save_episode">) {
  return Effect.gen(function* () {
    const actor = yield* ActorContext;
    const runtime = yield* Runtime;
    yield* Effect.try({
      try: () => authorize(actor, "drafts:write", input.slug, runtime.now()),
      catch: (cause) => {
        if (cause instanceof DomainError) {
          return cause;
        }

        throw cause;
      },
    });
    const assets = yield* Assets;

    if (input.episode.audio) {
      yield* assets.verify(input.episode.audio, input.slug, "audio");
    }

    return yield* mutate("save_episode", "drafts:write", input, Episode, (tx, a, now) => {
      const previous = tx.episode(input.id);

      if ((previous?.revision ?? 0) !== input.revision) {
        throw fail("Conflict", "Episode changed. Reload and merge your edits.");
      }

      const episode = workingEpisode(input, previous, tx.nextRevision("episode", input.id), now);

      tx.saveEpisode(episode);
      tx.audit({
        actor: a.id,
        source: a.source,
        operation: "save_episode",
        resource: episode.id,
        time: now,
        before: previous?.revision ?? null,
        after: episode.revision,
        releaseId: null,
      });

      return episode;
    });
  });
}

function releaseContent(
  tx: Transaction,
  release: Pick<Release, "showRevision" | "episodeId" | "episodeRevision" | "withdraw">,
) {
  const manifest = tx.manifest();
  const revision = release.showRevision ?? manifest.show;

  if (!revision) {
    throw fail("Precondition", "Release initial show settings explicitly with the first episode.");
  }

  const show = required(tx.revision("show", tx.show().slug, revision), "Show revision not found.");

  const episode =
    release.episodeId && release.episodeRevision
      ? required(
          tx.revision("episode", release.episodeId, release.episodeRevision),
          "Episode revision not found.",
        )
      : undefined;

  const report = validate(show, release.withdraw ? undefined : episode);

  if (!report.valid) {
    throw fail("Precondition", report.checks.map((c) => c.message).join(" "));
  }

  if (episode) {
    validateMarkers(episode);
  }

  return { show, episode };
}

function checkBase(tx: Transaction, release: Release) {
  const manifest = tx.manifest();

  if (release.showRevision !== null && manifest.show !== release.expectedShow) {
    throw fail("Conflict", "Released show changed. Prepare a new release.");
  }

  if (
    release.episodeId &&
    (manifest.episodes[release.episodeId]?.revision ?? null) !== release.expectedEpisode
  ) {
    throw fail("Conflict", "Released episode changed. Prepare a new release.");
  }
}

export function prepareRelease(input: Input<"prepare_release">) {
  return mutate(
    "prepare_release",
    "releases:prepare",
    input,
    ReleaseSchema,
    (tx, actor, now, id) => {
      if (!input.showRevision && !input.episodeId) {
        throw fail("Validation", "Select a show or episode revision.");
      }

      if (!!input.episodeId !== !!input.episodeRevision) {
        throw fail("Validation", "Episode ID and revision are required together.");
      }

      if (input.withdraw && !input.episodeId) {
        throw fail("Validation", "Withdrawal requires an episode.");
      }

      releaseContent(tx, input);

      const release: Release = {
        id: id(),
        slug: input.slug,
        showRevision: input.showRevision,
        episodeId: input.episodeId,
        episodeRevision: input.episodeRevision,
        expectedShow: input.expectedShow,
        expectedEpisode: input.expectedEpisode,
        withdraw: input.withdraw,
        status: "prepared",
        actor: actor.id,
        authority: [],
        acceptedAt: null,
        at: null,
        createdAt: now,
        attempts: 0,
        error: null,
        snapshot: null,
        completedAt: null,
      };

      checkBase(tx, release);
      tx.saveRelease(release);

      return release;
    },
  );
}

function releaseAuthority(actor: Actor, capability: Capability, slug: string, now: number) {
  if (actor.kind === "owner") {
    return ["owner"];
  }

  return actor.grants.flatMap((grant) =>
    grant.capabilities.includes(capability) &&
    grant.shows.includes(slug) &&
    !grant.revokedAt &&
    (!grant.expiresAt || Date.parse(grant.expiresAt) > now)
      ? [grant.id]
      : [],
  );
}

function validateSchedule(release: Release, scheduled: boolean, at: string, now: number) {
  if (scheduled && (release.showRevision || !release.episodeId)) {
    throw fail(
      "Precondition",
      "Schedules target an episode; release show settings immediately first.",
    );
  }

  if (scheduled && Date.parse(at) <= now) {
    throw fail("Validation", "Schedule time must be in the future.");
  }
}

export function retryRelease(input: Input<"retry_release">) {
  return Effect.gen(function* () {
    const actor = yield* ActorContext;
    const runtime = yield* Runtime;
    const repo = yield* Repository;
    const scheduler = yield* Scheduler;

    const current = yield* repo.transaction((tx) => {
      authorize(actor, "releases:publish", input.slug, runtime.now());
      const receipt = mutationReceipt(tx, actor, "retry_release", input, ReleaseSchema);

      return {
        replayed: !!receipt.replay,
        release:
          receipt.replay?.result ?? required(tx.release(input.releaseId), "Release not found."),
      };
    });

    if (current.replayed) {
      return current.release;
    }

    if (["publishing", "queued", "scheduled"].includes(current.release.status)) {
      yield* scheduler.arm(runtime.now() + 100);
    }

    // Arm before committing the receipt so an interrupted request can be retried.
    // Read the release again: publication may have advanced while the alarm was written.
    return yield* mutate("retry_release", "releases:publish", input, ReleaseSchema, (tx) =>
      required(tx.release(input.releaseId), "Release not found."),
    );
  });
}

export function acceptRelease(
  input: Input<"publish_release"> | Input<"schedule_release">,
  scheduled: boolean,
) {
  return Effect.gen(function* () {
    const capability = scheduled ? "releases:schedule" : "releases:publish";
    const actor = yield* ActorContext;
    const runtime = yield* Runtime;
    const repo = yield* Repository;
    const assets = yield* Assets;

    const content = yield* repo.transaction((tx) => {
      authorize(actor, capability, input.slug, runtime.now());

      return releaseContent(tx, required(tx.release(input.releaseId), "Release not found."));
    });

    if (content.show.cover) {
      yield* assets.verify(content.show.cover, input.slug, "image");
    }

    if (content.episode?.audio) {
      yield* assets.verify(content.episode.audio, input.slug, "audio");
    }

    const scheduler = yield* Scheduler;
    // Arm before transaction; interruption cannot strand an accepted job. A no-op
    // wake after a rejected command is harmless. Durable work outlives the client.
    yield* scheduler.arm(runtime.now() + 1000);

    return yield* mutate(
      scheduled ? "schedule_release" : "publish_release",
      capability,
      input,
      ReleaseSchema,
      (tx, a, now) => {
        const release = required(tx.release(input.releaseId), "Release not found.");

        if (release.status !== "prepared") {
          throw fail(
            "Conflict",
            `Release is ${release.status}. Retry with the original idempotency key.`,
          );
        }

        if (release.withdraw) {
          authorize(a, "releases:withdraw", input.slug, runtime.now());
        }

        const at = "at" in input ? new Date(input.at).toISOString() : now;

        validateSchedule(release, scheduled, at, runtime.now());
        checkBase(tx, release);

        if (
          tx
            .releases()
            .some(
              (r) =>
                r.id !== release.id &&
                ["queued", "scheduled", "publishing"].includes(r.status) &&
                ((release.episodeId && r.episodeId === release.episodeId) ||
                  (release.showRevision && r.showRevision)),
            )
        ) {
          throw fail(
            "Conflict",
            "A pending release already targets this resource. Cancel it explicitly first.",
          );
        }

        const accepted: Release = {
          ...release,
          status: scheduled ? "scheduled" : "queued",
          at,
          actor: a.id,
          authority: releaseAuthority(a, capability, input.slug, runtime.now()),
          acceptedAt: now,
        };

        tx.saveRelease(accepted);
        tx.audit({
          actor: a.id,
          source: a.source,
          operation: scheduled ? "schedule_release" : "publish_release",
          resource: release.episodeId ?? input.slug,
          time: now,
          before: release.expectedEpisode ?? release.expectedShow,
          after: release.episodeRevision ?? release.showRevision,
          releaseId: release.id,
        });

        return accepted;
      },
    );
  });
}

export function cancelRelease(input: Input<"cancel_release">) {
  return mutate("cancel_release", "releases:cancel", input, ReleaseSchema, (tx, actor, now) => {
    const release = required(tx.release(input.releaseId), "Release not found.");

    if (!["prepared", "queued", "scheduled"].includes(release.status)) {
      return release;
    }

    const cancelled: Release = { ...release, status: "cancelled" };
    tx.saveRelease(cancelled);
    tx.audit({
      actor: actor.id,
      source: actor.source,
      operation: "cancel_release",
      resource: release.id,
      time: now,
      before: null,
      after: null,
      releaseId: release.id,
    });

    return cancelled;
  });
}

// Freeze one public generation at a time; later jobs merge only after it commits.
function applyEpisodeRelease(next: Manifest, release: Release & { at: string }) {
  if (release.episodeId) {
    if (release.withdraw) {
      delete next.episodes[release.episodeId];
    } else {
      next.episodes[release.episodeId] = {
        revision: required(release.episodeRevision, "Release episode revision is missing."),
        publishedAt: next.episodes[release.episodeId]?.publishedAt ?? release.at,
      };
    }
  }
}

function publicationJobs(tx: Transaction) {
  return tx
    .releases()
    .filter((release) => ["queued", "scheduled", "publishing"].includes(release.status))
    .map((release) => ({
      ...release,
      at: required(release.at, "Accepted release time is missing."),
    }));
}

function startPublication(tx: Transaction, now: number) {
  const releases = publicationJobs(tx);

  const release =
    releases.find((r) => r.status === "publishing") ??
    releases
      .filter((r) => ["queued", "scheduled"].includes(r.status) && Date.parse(r.at) <= now)
      .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))[0];

  if (!release) {
    return null;
  }

  if (!release.snapshot) {
    try {
      checkBase(tx, release);
      releaseContent(tx, release);
    } catch (error) {
      if (!(error instanceof DomainError)) {
        throw error;
      }

      tx.saveRelease({ ...release, status: "conflicted", error: error.message });

      return null;
    }
  }

  const next = release.snapshot ?? structuredClone(tx.manifest());

  if (!release.snapshot) {
    next.generation++;

    if (release.showRevision) {
      next.show = release.showRevision;
    }

    applyEpisodeRelease(next, release);
  }

  const current = {
    ...release,
    snapshot: next,
    status: "publishing" as const,
    attempts: release.attempts + 1,
  };

  tx.saveRelease(current);

  const showRevision = required(next.show, "Released show reference is missing.");

  const show = required(
    tx.revision("show", tx.show().slug, showRevision),
    "Released show revision is missing.",
  );

  const episodes = Object.entries(next.episodes)
    .map(([id, ref]) => ({
      ...required(
        tx.revision("episode", id, ref.revision),
        "Released episode revision is missing.",
      ),
      publishAt: ref.publishedAt,
    }))
    .sort((a, b) => b.publishAt.localeCompare(a.publishAt) || b.id.localeCompare(a.id))
    .slice(0, show.feedLimit);

  return { release: current, show, episodes };
}

export const publishDue = Effect.gen(function* () {
  const repo = yield* Repository;
  const runtime = yield* Runtime;
  const scheduler = yield* Scheduler;
  const assets = yield* Assets;
  yield* scheduler.arm(runtime.now() + 60_000);

  const job = yield* repo.transaction((tx) => startPublication(tx, runtime.now()));

  if (job) {
    const result = yield* Effect.match(
      Effect.gen(function* () {
        if (job.show.cover) {
          yield* assets.promote(job.show.cover);
        }

        for (const episode of job.episodes) {
          if (episode.audio) {
            yield* assets.promote(episode.audio);
          }
        }

        yield* assets.publish(
          job.show,
          job.episodes,
          job.release.snapshot.generation,
          job.release.at,
        );
      }),
      { onFailure: () => false, onSuccess: () => true },
    );

    if (!result) {
      yield* repo.transaction((tx) =>
        tx.saveRelease({
          ...job.release,
          error: "Publication failed; retry scheduled. Previously public objects remain available.",
        }),
      );
      yield* scheduler.arm(runtime.now() + 60_000);

      return;
    }

    yield* repo.transaction((tx) => {
      tx.saveManifest(job.release.snapshot);
      tx.saveRelease({
        ...job.release,
        status: "completed",
        completedAt: new Date(runtime.now()).toISOString(),
        error: null,
      });
    });
  }

  const next = yield* repo.transaction(
    (tx) =>
      publicationJobs(tx)
        .map((r) => Date.parse(r.at))
        .sort((a, b) => a - b)[0],
  );

  if (next !== undefined) {
    yield* scheduler.arm(Math.max(runtime.now() + 100, next));
  } else {
    yield* scheduler.sleep;
  }
});
