import { Context, Effect, Option, Schema } from "effect";
import {
  fail,
  DomainError,
  Episode,
  EpisodeInput,
  Show,
  importedEpisodeId,
} from "@podstead/contracts";
import {
  ReleaseStateSchema,
  proposeRelease,
  transitionRelease,
  isPendingRelease,
  planPublication,
  publicationAlarm,
} from "./release-machine";
import type { ReleaseState, PublishingRelease, PendingRelease } from "./release-machine";

export * from "./release-machine";

import type {
  Actor,
  Asset,
  Capability,
  FeedLock,
  Input,
  Manifest,
  Transcript,
  ValidationReport,
} from "@podstead/contracts";

export type Audit = {
  actor: string;
  source: string;
  operation: string;
  resource: string;
  time: string;
  before: number | null;
  after: number | null;
  releaseId: string | null;
  ownerConfirmation?: { email: string; feedUrl: string; snapshot: string };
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
  release(id: string): ReleaseState | null;
  pendingReleases(): Array<PendingRelease>;
  saveRelease(release: ReleaseState): void;
  receipt(key: string, operation: string): { fingerprint: string; result: Schema.Json } | null;
  saveReceipt(key: string, fingerprint: string, result: Schema.Json): void;
  audit(record: Audit): void;
}

export class Repository extends Context.Service<
  Repository,
  {
    transaction: <A>(f: (tx: Transaction) => A) => Effect.Effect<A, DomainError>;
  }
>()("podstead/Repository") {}

export class Assets extends Context.Service<
  Assets,
  {
    verify: (
      asset: Asset,
      slug: string,
      kind: "audio" | "image" | "transcript",
    ) => Effect.Effect<void, DomainError>;
    promote: (asset: Asset) => Effect.Effect<void, DomainError>;
    publish: (
      show: Show,
      episodes: ReadonlyArray<Episode & { publishAt: string }>,
      manifest: Manifest,
      at: string,
    ) => Effect.Effect<void, DomainError>;
  }
>()("podstead/Assets") {}

export class Scheduler extends Context.Service<
  Scheduler,
  { arm: (at: number) => Effect.Effect<void, DomainError>; sleep: Effect.Effect<void, DomainError> }
>()("podstead/Scheduler") {}

export class ActorContext extends Context.Service<ActorContext, Actor>()("podstead/Actor") {}

export class Runtime extends Context.Service<Runtime, { now: () => number; id: () => string }>()(
  "podstead/Runtime",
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
        (capability === "podcasts:create" ||
          slug === undefined ||
          g.allShows === true ||
          g.shows.includes(slug)),
    )
  );
}

export function seesAllShows(actor: Actor, now = Date.now()) {
  return (
    actor.kind === "owner" ||
    actor.grants.some(
      (g) =>
        g.allShows === true &&
        !g.revokedAt &&
        (!g.expiresAt || Date.parse(g.expiresAt) > now) &&
        g.capabilities.includes("podcasts:read"),
    )
  );
}

export function readableShows(actor: Actor, now = Date.now()): Array<string> {
  const slugs = new Set<string>();

  for (const grant of actor.grants) {
    if (
      !grant.revokedAt &&
      (!grant.expiresAt || Date.parse(grant.expiresAt) > now) &&
      grant.capabilities.includes("podcasts:read")
    ) {
      for (const slug of grant.shows) {
        slugs.add(slug);
      }
    }
  }

  return [...slugs];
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

function validateMarkers(episode: EpisodeInput) {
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

function verifyTranscripts(transcripts: ReadonlyArray<Transcript> | undefined, slug: string) {
  return Effect.gen(function* () {
    const assets = yield* Assets;

    for (const transcript of transcripts ?? []) {
      yield* assets.verify(transcript.file, slug, "transcript");
    }
  });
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

type MutationInput = { slug: string; idempotencyKey: string; revision?: number };

const ReceiptRevision = Schema.fromJsonString(Schema.Struct({ revision: Schema.Number }));

function retryOfSavedDraft(priorFingerprint: string, input: MutationInput, savedRevision: number) {
  if (input.revision !== savedRevision) {
    return false;
  }

  return Option.match(Schema.decodeUnknownOption(ReceiptRevision)(priorFingerprint), {
    onNone: () => false,
    onSome: (original) =>
      fingerprint({ ...input, revision: original.revision }) === priorFingerprint,
  });
}

function mutationReceipt<A extends Schema.Json>(
  tx: Transaction,
  actor: Actor,
  operation: string,
  input: MutationInput,
  resultSchema: Schema.Codec<A>,
  savedRevision?: (result: A) => number,
) {
  const key = fingerprint([actor.id, operation, input.slug, input.idempotencyKey]);
  const hash = fingerprint(input);
  const prior = tx.receipt(key, operation);

  if (!prior) {
    return { key, hash, replay: null };
  }

  const result = Schema.decodeUnknownSync(resultSchema)(prior.result);

  if (
    prior.fingerprint !== hash &&
    !(savedRevision && retryOfSavedDraft(prior.fingerprint, input, savedRevision(result)))
  ) {
    throw fail("Conflict", "Idempotency key was already used with different input.");
  }

  return { key, hash, replay: { result } };
}

function mutate<A extends Schema.Json>(
  operation: string,
  capability: Capability,
  input: MutationInput,
  resultSchema: Schema.Codec<A>,
  f: (tx: Transaction, actor: Actor, now: string, id: () => string) => A,
  savedRevision?: (result: A) => number,
) {
  return Effect.gen(function* () {
    const actor = yield* ActorContext;
    const runtime = yield* Runtime;
    const repository = yield* Repository;

    return yield* repository.transaction((tx) => {
      authorize(actor, capability, input.slug, runtime.now());
      const receipt = mutationReceipt(tx, actor, operation, input, resultSchema, savedRevision);

      if (receipt.replay) {
        return receipt.replay.result;
      }

      const result = f(tx, actor, new Date(runtime.now()).toISOString(), runtime.id);
      tx.saveReceipt(receipt.key, receipt.hash, result);

      return result;
    });
  });
}

const savedDraftRevision = (draft: { revision: number }) => draft.revision;

function unchanged<A extends Schema.Json>(candidate: A, current: A) {
  return fingerprint(candidate) === fingerprint(current);
}

function workingShow(input: Input<"save_podcast">, previous: Show): Show {
  const { migrationSourceUrl: patchMigration, ...restPatch } = input.show;
  const { migrationSourceUrl: previousMigration, ...restPrevious } = previous;
  const nextMigration = patchMigration === undefined ? previousMigration : patchMigration;
  const show: Show = { ...restPrevious, ...restPatch, slug: input.slug };

  return nextMigration === undefined || nextMigration === null
    ? show
    : { ...show, migrationSourceUrl: nextMigration };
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

    return yield* mutate(
      "save_podcast",
      "drafts:write",
      input,
      Show,
      (tx, a, now) => {
        const previous = tx.show();

        if (previous.revision !== input.revision) {
          throw fail("Conflict", "Show changed. Reload and merge your edits.");
        }

        const candidate = workingShow(input, previous);

        if (unchanged(candidate, previous)) {
          return previous;
        }

        const show: Show = { ...candidate, revision: tx.nextRevision("show", input.slug) };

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
      },
      savedDraftRevision,
    );
  });
}

function resolveEpisodeInput(
  previous: Episode | null,
  patch: Input<"save_episode">["episode"],
): EpisodeInput {
  if (previous) {
    const {
      id: _id,
      guid: _guid,
      revision: _revision,
      createdAt: _createdAt,
      importedSource: _importedSource,
      ...current
    } = previous;

    return { ...current, ...patch };
  }

  if (!patch.title) {
    throw fail("Validation", "New episodes require a title.");
  }

  return Schema.decodeUnknownSync(EpisodeInput)(patch);
}

function audioReplaced(previous: Episode | null, patch: Input<"save_episode">["episode"]) {
  return previous !== null && patch.audio !== undefined && previous.audio?.key !== patch.audio?.key;
}

function workingEpisode(
  input: Input<"save_episode">,
  previous: Episode | null,
  revision: number,
  now: string,
): Episode {
  const resolved = resolveEpisodeInput(previous, input.episode);

  const clearMarkers =
    audioReplaced(previous, input.episode) &&
    input.episode.markers === undefined &&
    (!input.carryMarkers || input.episode.audio === null);

  const data: EpisodeInput = clearMarkers ? { ...resolved, markers: [] } : resolved;

  validateMarkers(data);

  let episode: Episode = {
    ...data,
    id: input.id,
    guid: previous?.guid ?? `urn:uuid:${input.id}`,
    revision,
    createdAt: previous?.createdAt ?? now,
  };

  if (previous?.importedSource) {
    episode = { ...episode, importedSource: previous.importedSource };
  }

  return episode;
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

    yield* verifyTranscripts(input.episode.transcripts, input.slug);

    return yield* mutate(
      "save_episode",
      "drafts:write",
      input,
      Episode,
      (tx, a, now) => {
        const previous = tx.episode(input.id);

        if ((previous?.revision ?? 0) !== input.revision) {
          throw fail("Conflict", "Episode changed. Reload and merge your edits.");
        }

        if (
          previous &&
          unchanged(workingEpisode(input, previous, previous.revision, now), previous)
        ) {
          return previous;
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
      },
      savedDraftRevision,
    );
  });
}

function confirmedOwner(lock: FeedLock | undefined, feedUrl: string) {
  if (!lock) {
    return Effect.succeed(null);
  }

  if (!lock.confirmedOwner) {
    return Effect.fail(
      fail(
        "Precondition",
        "This feed is locked by its owner. Unlock it at the current host and inspect it again, or have the owner confirm ownership with inspect_podcast_feed.",
      ),
    );
  }

  if (lock.confirmedOwner.email.toLowerCase() !== lock.ownerEmail?.toLowerCase()) {
    return Effect.fail(
      fail("Forbidden", "The confirmed email does not match the feed's owner email."),
    );
  }

  return Effect.succeed({ ...lock.confirmedOwner, feedUrl });
}

export function importEpisode(input: Input<"import_episode">) {
  return Effect.gen(function* () {
    const actor = yield* ActorContext;
    const runtime = yield* Runtime;

    if (!allowed(actor, "drafts:write", input.slug, runtime.now())) {
      return yield* Effect.fail(fail("Forbidden", "Requires drafts:write for this podcast."));
    }

    const audio = input.episode.audio;

    if (!audio || audio.bytes !== input.source.bytes || audio.type !== input.source.type) {
      return yield* Effect.fail(
        fail("Validation", "Uploaded audio must match the source enclosure length and type."),
      );
    }

    if (Date.parse(input.source.publishedAt) > runtime.now()) {
      return yield* Effect.fail(
        fail("Validation", "Only previously published episodes can be imported."),
      );
    }

    const { lock, ...imported } = input.source;
    const ownerConfirmation = yield* confirmedOwner(lock, imported.feedUrl);
    const assets = yield* Assets;
    yield* assets.verify(audio, input.slug, "audio");
    yield* verifyTranscripts(input.episode.transcripts, input.slug);
    const id = yield* importedEpisodeId(imported.guid);

    return yield* mutate("import_episode", "drafts:write", input, Episode, (tx, a, now) => {
      const previous = tx.episode(id);

      const source = {
        ...imported,
        publishedAt: new Date(imported.publishedAt).toISOString(),
      };

      if (previous) {
        if (
          fingerprint(previous.importedSource ?? null) !== fingerprint(source) ||
          fingerprint(Schema.encodeSync(EpisodeInput)(previous)) !== fingerprint(input.episode)
        ) {
          throw fail(
            "Conflict",
            "This GUID is already imported with different content. Read the existing episode; use an explicit correction, never create a duplicate.",
          );
        }

        return previous;
      }

      validateMarkers(input.episode);

      const episode = {
        ...input.episode,
        id,
        guid: source.guid,
        importedSource: source,
        revision: tx.nextRevision("episode", id),
        createdAt: now,
      };

      const audit: Audit = {
        actor: a.id,
        source: a.source,
        operation: "import_episode",
        resource: id,
        time: now,
        before: null,
        after: episode.revision,
        releaseId: null,
      };

      if (ownerConfirmation) {
        audit.ownerConfirmation = ownerConfirmation;
      }

      tx.saveEpisode(episode);
      tx.audit(audit);

      return episode;
    });
  });
}

function releaseContent(
  tx: Transaction,
  release: Pick<ReleaseState, "showRevision" | "episodeId" | "episodeRevision" | "withdraw">,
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
    throw fail(
      "Precondition",
      [
        ...staleRevisions(tx, show, release.withdraw ? undefined : episode),
        ...report.checks.map((c) => c.message),
      ].join(" "),
    );
  }

  if (episode) {
    validateMarkers(episode);
  }

  return { show, episode };
}

function staleRevisions(tx: Transaction, show: Show, episode: Episode | undefined) {
  const currentShow = tx.show().revision;
  const currentEpisode = episode ? (tx.episode(episode.id)?.revision ?? episode.revision) : 0;

  const stale = [
    ...(show.revision === currentShow
      ? []
      : [
          `Show revision ${show.revision} is out of date; the current draft is revision ${currentShow}.`,
        ]),
    ...(episode && episode.revision !== currentEpisode
      ? [
          `Episode revision ${episode.revision} is out of date; the current draft is revision ${currentEpisode}.`,
        ]
      : []),
  ];

  return stale.length
    ? [
        ...stale,
        "Prepare the release with the current revision. Problems in the revision you chose:",
      ]
    : [];
}

function checkBase(tx: Transaction, release: ReleaseState) {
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
    ReleaseStateSchema,
    (tx, actor, now, id) => {
      const release = proposeRelease({
        id: id(),
        slug: input.slug,
        showRevision: input.showRevision,
        episodeId: input.episodeId,
        episodeRevision: input.episodeRevision,
        expectedShow: input.expectedShow,
        expectedEpisode: input.expectedEpisode,
        withdraw: input.withdraw,
        actor: actor.id,
        createdAt: now,
      });

      releaseContent(tx, release);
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
    (grant.allShows === true || grant.shows.includes(slug)) &&
    !grant.revokedAt &&
    (!grant.expiresAt || Date.parse(grant.expiresAt) > now)
      ? [grant.id]
      : [],
  );
}

export function retryRelease(input: Input<"retry_release">) {
  return Effect.gen(function* () {
    const actor = yield* ActorContext;
    const runtime = yield* Runtime;
    const repo = yield* Repository;
    const scheduler = yield* Scheduler;

    const current = yield* repo.transaction((tx) => {
      authorize(actor, "releases:publish", input.slug, runtime.now());
      const receipt = mutationReceipt(tx, actor, "retry_release", input, ReleaseStateSchema);

      return {
        replayed: !!receipt.replay,
        release:
          receipt.replay?.result ?? required(tx.release(input.releaseId), "Release not found."),
      };
    });

    if (current.replayed) {
      return current.release;
    }

    if (isPendingRelease(current.release)) {
      yield* scheduler.arm(runtime.now() + 100);
    }

    return yield* mutate("retry_release", "releases:publish", input, ReleaseStateSchema, (tx) =>
      required(tx.release(input.releaseId), "Release not found."),
    );
  });
}

export type ReleaseAcceptance =
  | { kind: "publish"; input: Input<"publish_release"> }
  | { kind: "schedule"; input: Input<"schedule_release"> };

export function acceptRelease(command: ReleaseAcceptance) {
  return Effect.gen(function* () {
    const { input } = command;
    const operation = command.kind === "schedule" ? "schedule_release" : "publish_release";
    const capability = command.kind === "schedule" ? "releases:schedule" : "releases:publish";
    const actor = yield* ActorContext;
    const runtime = yield* Runtime;
    const repo = yield* Repository;
    const assets = yield* Assets;

    const initial = yield* repo.transaction((tx) => {
      authorize(actor, capability, input.slug, runtime.now());
      const receipt = mutationReceipt(tx, actor, operation, input, ReleaseStateSchema);

      if (receipt.replay) {
        return { replayed: true as const, release: receipt.replay.result };
      }

      const release = required(tx.release(input.releaseId), "Release not found.");

      if (release.withdraw) {
        authorize(actor, "releases:withdraw", input.slug, runtime.now());
      }

      return { replayed: false as const, content: releaseContent(tx, release) };
    });

    if (initial.replayed) {
      return initial.release;
    }

    if (initial.content.show.cover) {
      yield* assets.verify(initial.content.show.cover, input.slug, "image");
    }

    if (initial.content.episode?.audio) {
      yield* assets.verify(initial.content.episode.audio, input.slug, "audio");
    }

    yield* verifyTranscripts(initial.content.episode?.transcripts, input.slug);

    const scheduler = yield* Scheduler;

    yield* scheduler.arm(runtime.now() + 1000);

    return yield* mutate(operation, capability, input, ReleaseStateSchema, (tx, a, now) => {
      const release = required(tx.release(input.releaseId), "Release not found.");

      if (release.withdraw) {
        authorize(a, "releases:withdraw", input.slug, runtime.now());
      }

      const authorization = {
        actor: a.id,
        authority: releaseAuthority(a, capability, input.slug, runtime.now()),
        acceptedAt: now,
      };

      const accepted =
        command.kind === "schedule"
          ? transitionRelease(release, {
              type: "schedule",
              ...authorization,
              at: new Date(command.input.at).toISOString(),
            })
          : transitionRelease(release, { type: "publish", ...authorization });

      checkBase(tx, release);

      if (
        tx
          .pendingReleases()
          .some(
            (r) =>
              r.id !== release.id &&
              ((release.episodeId && r.episodeId === release.episodeId) ||
                (release.showRevision && r.showRevision)),
          )
      ) {
        throw fail(
          "Conflict",
          "A pending release already targets this resource. Cancel it explicitly first.",
        );
      }

      tx.saveRelease(accepted);
      tx.audit({
        actor: a.id,
        source: a.source,
        operation,
        resource: release.episodeId ?? input.slug,
        time: now,
        before: release.expectedEpisode ?? release.expectedShow,
        after: release.episodeRevision ?? release.showRevision,
        releaseId: release.id,
      });

      return accepted;
    });
  });
}

export function cancelRelease(input: Input<"cancel_release">) {
  return mutate(
    "cancel_release",
    "releases:cancel",
    input,
    ReleaseStateSchema,
    (tx, actor, now) => {
      const release = required(tx.release(input.releaseId), "Release not found.");

      const cancelled = transitionRelease(release, { type: "cancel" });

      if (cancelled === release) {
        return release;
      }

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
    },
  );
}

function startPublication(tx: Transaction, now: number) {
  const plan = planPublication(tx.pendingReleases(), now);

  if (plan.kind === "idle" || plan.kind === "waiting") {
    return null;
  }

  let current: PublishingRelease;

  if (plan.kind === "resume") {
    current = transitionRelease(plan.release, { type: "retry-publication" });
  } else {
    let content: ReturnType<typeof releaseContent>;

    try {
      checkBase(tx, plan.release);
      content = releaseContent(tx, plan.release);
    } catch (error) {
      if (!(error instanceof DomainError)) {
        throw error;
      }

      tx.saveRelease(
        transitionRelease(plan.release, { type: "base-conflicted", message: error.message }),
      );

      return null;
    }

    current = transitionRelease(plan.release, {
      type: "activate",
      manifest: tx.manifest(),
      now,
      originalPublishedAt: content.episode?.importedSource?.publishedAt,
    });
  }

  tx.saveRelease(current);
  const snapshot = current.snapshot;
  const showRevision = required(snapshot.show, "Released show reference is missing.");

  const show = required(
    tx.revision("show", tx.show().slug, showRevision),
    "Released show revision is missing.",
  );

  const episodes = Object.entries(snapshot.episodes)
    .sort(
      ([leftId, left], [rightId, right]) =>
        right.publishedAt.localeCompare(left.publishedAt) || rightId.localeCompare(leftId),
    )
    .slice(0, show.feedLimit)
    .map(([id, ref]) => ({
      ...required(
        tx.revision("episode", id, ref.revision),
        "Released episode revision is missing.",
      ),
      publishAt: ref.publishedAt,
    }));

  return { release: current, show, episodes };
}

const publicationRetryMs = 60_000;

function retryTime(at: number) {
  return `${new Date(at).toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

function publicationFailure(error: DomainError, attempt: number, retryAt: number) {
  return `Attempt ${attempt} failed: ${error.message} Podstead tries again automatically at ${retryTime(retryAt)}. Listeners keep the previously published feed and files until then.`;
}

export const publishDue = Effect.gen(function* () {
  const repo = yield* Repository;
  const runtime = yield* Runtime;
  const scheduler = yield* Scheduler;
  const assets = yield* Assets;
  yield* scheduler.arm(runtime.now() + publicationRetryMs);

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

          for (const transcript of episode.transcripts) {
            yield* assets.promote(transcript.file);
          }
        }

        yield* assets.publish(job.show, job.episodes, job.release.snapshot, job.release.at);
      }),
      {
        onFailure: (error) => {
          const retryAt = runtime.now() + publicationRetryMs;

          return {
            type: "publication-failed" as const,
            retryAt,
            message: publicationFailure(error, job.release.attempts, retryAt),
          };
        },
        onSuccess: () => ({
          type: "publication-completed" as const,
          at: new Date(runtime.now()).toISOString(),
        }),
      },
    );

    if (result.type === "publication-failed") {
      const failed = transitionRelease(job.release, result);
      yield* repo.transaction((tx) => tx.saveRelease(failed));
      yield* scheduler.arm(result.retryAt);

      return;
    }

    const nextRelease = transitionRelease(job.release, result);

    yield* repo.transaction((tx) => {
      tx.saveManifest(nextRelease.snapshot);
      tx.saveRelease(nextRelease);
    });
  }

  const next = yield* repo.transaction((tx) =>
    publicationAlarm(planPublication(tx.pendingReleases(), runtime.now()), runtime.now()),
  );

  if (next.kind === "arm") {
    yield* scheduler.arm(next.at);
  } else {
    yield* scheduler.sleep;
  }
});
