import type { Deferred } from "effect";
import { Schema } from "effect";
import { fail, integer, ManifestSchema, ReleaseSchema, Timestamp } from "@podstead/contracts";
import type { Manifest, Release } from "@podstead/contracts";

const fields = ReleaseSchema.fields;

const inactive = {
  snapshot: Schema.Null,
  completedAt: Schema.Null,
  attempts: Schema.Literal(0),
  error: Schema.Null,
};

const unaccepted = {
  acceptedAt: Schema.Null,
  at: Schema.Null,
  authority: Schema.Array(Schema.String).check(Schema.isMaxLength(0)),
};

const accepted = {
  acceptedAt: Timestamp,
  at: Timestamp,
  authority: Schema.Array(Schema.String).check(Schema.isMinLength(1)),
};

const Prepared = Schema.Struct({
  ...fields,
  ...inactive,
  ...unaccepted,
  status: Schema.Literal("prepared"),
});

const Queued = Schema.Struct({
  ...fields,
  ...inactive,
  ...accepted,
  status: Schema.Literal("queued"),
});

const Scheduled = Schema.Struct({
  ...fields,
  ...inactive,
  ...accepted,
  status: Schema.Literal("scheduled"),
  showRevision: Schema.Null,
  episodeId: fields.id,
  episodeRevision: integer(1),
});

const FrozenManifest = Schema.Struct({
  ...ManifestSchema.fields,
  generation: integer(1),
  show: integer(1),
});

const Publishing = Schema.Struct({
  ...fields,
  ...accepted,
  status: Schema.Literal("publishing"),
  snapshot: FrozenManifest,
  completedAt: Schema.Null,
  attempts: integer(1),
});

const Completed = Schema.Struct({
  ...Publishing.fields,
  status: Schema.Literal("completed"),
  completedAt: Timestamp,
  error: Schema.Null,
});

const Conflicted = Schema.Struct({
  ...fields,
  ...inactive,
  ...accepted,
  status: Schema.Literal("conflicted"),
  error: Schema.String,
});

const CancelledProposal = Schema.Struct({
  ...Prepared.fields,
  status: Schema.Literal("cancelled"),
});

const CancelledAcceptance = Schema.Struct({
  ...Queued.fields,
  status: Schema.Literal("cancelled"),
});

export const ReleaseStateSchema = Schema.Union([
  Prepared,
  Queued,
  Scheduled,
  Publishing,
  Completed,
  Conflicted,
  CancelledProposal,
  CancelledAcceptance,
]).check(
  Schema.makeFilter(
    (release) =>
      (release.showRevision !== null || release.episodeId !== null) &&
      (release.episodeId === null) === (release.episodeRevision === null) &&
      (!release.withdraw || release.episodeId !== null),
  ),
);

export type ReleaseState = typeof ReleaseStateSchema.Type;

export type PreparedRelease = typeof Prepared.Type;

export type AcceptedRelease = typeof Queued.Type | typeof Scheduled.Type;

export type PublishingRelease = typeof Publishing.Type;

export type PendingRelease = AcceptedRelease | PublishingRelease;

type Proposal = Pick<
  Release,
  | "id"
  | "slug"
  | "showRevision"
  | "episodeId"
  | "episodeRevision"
  | "expectedShow"
  | "expectedEpisode"
  | "withdraw"
  | "actor"
  | "createdAt"
>;

type Authorization = { actor: string; authority: ReadonlyArray<string>; acceptedAt: string };

type AcceptEvent = Authorization & ({ type: "publish" } | { type: "schedule"; at: string });

type ActivateEvent = {
  type: "activate";
  manifest: Manifest;
  now: number;
  originalPublishedAt?: string;
};

type RetryEvent = { type: "retry-publication" };

type FailureEvent = { type: "publication-failed"; message: string };

type CompleteEvent = { type: "publication-completed"; at: string };

type ConflictEvent = { type: "base-conflicted"; message: string };

export type ReleaseEvent =
  | AcceptEvent
  | ActivateEvent
  | RetryEvent
  | FailureEvent
  | CompleteEvent
  | ConflictEvent
  | { type: "cancel" };

export function proposeRelease(input: Proposal): PreparedRelease {
  if (!input.showRevision && !input.episodeId) {
    throw fail("Validation", "Select a show or episode revision.");
  }

  if (!!input.episodeId !== !!input.episodeRevision) {
    throw fail("Validation", "Episode ID and revision are required together.");
  }

  if (input.withdraw && !input.episodeId) {
    throw fail("Validation", "Withdrawal requires an episode.");
  }

  return Prepared.make({
    ...input,
    status: "prepared",
    authority: [],
    acceptedAt: null,
    at: null,
    attempts: 0,
    error: null,
    snapshot: null,
    completedAt: null,
  });
}

function invalidTransition(state: ReleaseState, event: ReleaseEvent): never {
  throw fail("Conflict", `Cannot ${event.type} a ${state.status} release.`);
}

function accept(state: ReleaseState, event: AcceptEvent): AcceptedRelease {
  if (state.status !== "prepared") {
    return invalidTransition(state, event);
  }

  const authorization = {
    actor: event.actor,
    authority: event.authority,
    acceptedAt: event.acceptedAt,
  };

  if (event.type === "publish") {
    return Queued.make({ ...state, ...authorization, status: "queued", at: event.acceptedAt });
  }

  if (state.showRevision !== null || !state.episodeId || !state.episodeRevision) {
    throw fail(
      "Precondition",
      "Schedules target an episode; release show settings immediately first.",
    );
  }

  if (Date.parse(event.at) <= Date.parse(event.acceptedAt)) {
    throw fail("Validation", "Schedule time must be in the future.");
  }

  return Scheduled.make({
    ...state,
    ...authorization,
    status: "scheduled",
    showRevision: null,
    episodeId: state.episodeId,
    episodeRevision: state.episodeRevision,
    at: event.at,
  });
}

function firstPublication(manifest: Manifest, at: string) {
  return (
    manifest.firstPublishedAt ??
    [...Object.values(manifest.episodes).map((episode) => episode.publishedAt), at].reduce(
      (earliest, time) => (Date.parse(time) < Date.parse(earliest) ? time : earliest),
    )
  );
}

function activate(state: ReleaseState, event: ActivateEvent): PublishingRelease {
  if (state.status !== "queued" && state.status !== "scheduled") {
    return invalidTransition(state, event);
  }

  if (Date.parse(state.at) > event.now) {
    throw fail("Precondition", "This release is not due yet.");
  }

  const snapshot = structuredClone(event.manifest);
  snapshot.generation++;
  snapshot.firstPublishedAt = firstPublication(event.manifest, state.at);

  if (state.showRevision !== null) {
    snapshot.show = state.showRevision;
  }

  if (state.episodeId !== null && state.episodeRevision !== null) {
    if (state.withdraw) {
      delete snapshot.episodes[state.episodeId];
    } else {
      snapshot.episodes[state.episodeId] = {
        revision: state.episodeRevision,
        publishedAt:
          snapshot.episodes[state.episodeId]?.publishedAt ?? event.originalPublishedAt ?? state.at,
      };
    }
  }

  if (snapshot.show === null) {
    throw fail("Precondition", "A publication needs a released show revision.");
  }

  return Publishing.make({
    ...state,
    status: "publishing",
    snapshot: { ...snapshot, show: snapshot.show },
    attempts: 1,
  });
}

export function transitionRelease(state: ReleaseState, event: AcceptEvent): AcceptedRelease;
export function transitionRelease(
  state: ReleaseState,
  event: ActivateEvent | RetryEvent | FailureEvent,
): PublishingRelease;
export function transitionRelease(state: ReleaseState, event: CompleteEvent): typeof Completed.Type;
export function transitionRelease(
  state: ReleaseState,
  event: CompleteEvent | FailureEvent,
): typeof Completed.Type | PublishingRelease;
export function transitionRelease(
  state: ReleaseState,
  event: ConflictEvent,
): typeof Conflicted.Type;
export function transitionRelease(state: ReleaseState, event: ReleaseEvent): ReleaseState;
export function transitionRelease(state: ReleaseState, event: ReleaseEvent): ReleaseState {
  switch (event.type) {
    case "publish":
    case "schedule":
      return accept(state, event);
    case "activate":
      return activate(state, event);
    case "retry-publication":
      if (state.status !== "publishing") {
        return invalidTransition(state, event);
      }

      return Publishing.make({ ...state, attempts: state.attempts + 1 });
    case "publication-failed":
      if (state.status !== "publishing") {
        return invalidTransition(state, event);
      }

      return Publishing.make({ ...state, error: event.message });
    case "publication-completed":
      if (state.status !== "publishing") {
        return invalidTransition(state, event);
      }

      return Completed.make({ ...state, status: "completed", completedAt: event.at, error: null });
    case "base-conflicted":
      if (state.status !== "queued" && state.status !== "scheduled") {
        return invalidTransition(state, event);
      }

      return Conflicted.make({ ...state, status: "conflicted", error: event.message });
    case "cancel":
      switch (state.status) {
        case "prepared":
          return CancelledProposal.make({ ...state, status: "cancelled" });
        case "queued":
        case "scheduled":
          return CancelledAcceptance.make({ ...state, status: "cancelled" });
        default:
          return state;
      }
  }
}

export function isPendingRelease(release: ReleaseState): release is PendingRelease {
  return (
    release.status === "queued" || release.status === "scheduled" || release.status === "publishing"
  );
}

export type PublicationPlan =
  | { kind: "idle" }
  | { kind: "waiting"; at: number }
  | { kind: "activate"; release: AcceptedRelease }
  | { kind: "resume"; release: PublishingRelease };

export function planPublication(
  releases: ReadonlyArray<ReleaseState>,
  now: number,
): PublicationPlan {
  const publishing = releases.filter((release) => release.status === "publishing");

  if (publishing.length > 1) {
    throw fail("Storage", "More than one publication generation is active.");
  }

  const active = publishing.at(0);

  if (active) {
    return { kind: "resume", release: active };
  }

  const next = releases
    .filter((release) => release.status === "queued" || release.status === "scheduled")
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id))
    .at(0);

  if (!next) {
    return { kind: "idle" };
  }

  const at = Date.parse(next.at);

  return at > now ? { kind: "waiting", at } : { kind: "activate", release: next };
}

export type AlarmDecision = { kind: "sleep" } | { kind: "arm"; at: number };

export function publicationAlarm(plan: PublicationPlan, now: number): AlarmDecision {
  switch (plan.kind) {
    case "idle":
      return { kind: "sleep" };
    case "waiting":
      return { kind: "arm", at: Math.max(now + 100, plan.at) };
    case "activate":
    case "resume":
      return { kind: "arm", at: now + 100 };
  }
}

export type AcceptanceState =
  { kind: "idle" } | { kind: "accepting"; requests: readonly [string, ...Array<string>] };

type AcceptanceEvent = { type: "started" | "finished"; id: string };

export function transitionAcceptance(
  state: AcceptanceState,
  event: AcceptanceEvent,
): AcceptanceState {
  const active = state.kind === "accepting" && state.requests.includes(event.id);

  if (event.type === "started") {
    if (!event.id || active) {
      throw new Error("Acceptance already started or missing its identity.");
    }

    return {
      kind: "accepting",
      requests: [event.id, ...(state.kind === "accepting" ? state.requests : [])],
    };
  }

  if (!active || state.kind !== "accepting") {
    throw new Error("Acceptance was not active.");
  }

  const [first, ...rest] = state.requests.filter((id) => id !== event.id);

  return first ? { kind: "accepting", requests: [first, ...rest] } : { kind: "idle" };
}

export function idlePublisherAlarm(state: AcceptanceState, now: number): AlarmDecision {
  return state.kind === "accepting" ? { kind: "arm", at: now + 1000 } : { kind: "sleep" };
}

export type PublisherRunState =
  { kind: "idle" } | { kind: "running"; completion: Deferred.Deferred<void, Error> };

type PublisherRunEvent =
  { type: "started"; completion: Deferred.Deferred<void, Error> } | { type: "finished" };

export function transitionPublisherRun(
  state: PublisherRunState,
  event: PublisherRunEvent,
): PublisherRunState {
  if (event.type === "started" && state.kind === "idle") {
    return { kind: "running", completion: event.completion };
  }

  if (event.type === "finished" && state.kind === "running") {
    return { kind: "idle" };
  }

  throw new Error(`Cannot ${event.type} a ${state.kind} publisher.`);
}
