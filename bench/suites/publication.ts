import { Deferred, Schema } from "effect";
import {
  ReleaseStateSchema,
  transitionRelease,
  planPublication,
  publicationAlarm,
  transitionAcceptance,
  transitionPublisherRun,
  idlePublisherAlarm,
} from "../../packages/core/src/release-machine";
import type {
  ReleaseState,
  PublicationPlan,
  AlarmDecision,
  AcceptanceState,
  PublisherRunState,
} from "../../packages/core/src/release-machine";
import { migrationState, transitionMigration } from "../../src/migration";
import type { MigrationState } from "../../src/migration";
import { scenario as c, rejected } from "../harness";
import type { Cases, Suite } from "../harness";
import {
  prepared,
  queued,
  scheduled,
  publishing,
  completed,
  cancelled,
  conflicted,
  now,
  time,
  manifest,
  authorization,
  proposal,
} from "../fixtures";

const releaseStates = { prepared, queued, scheduled, publishing, completed, cancelled, conflicted };

const validation = Object.fromEntries(
  Object.entries(releaseStates).map(([state, value]) => {
    const document = JSON.stringify(value);

    return [
      state,
      [
        c(
          "decode-persisted",
          state,
          () => Schema.decodeUnknownSync(ReleaseStateSchema)(JSON.parse(document)).status,
        ),
      ] satisfies Cases,
    ];
  }),
);

const accepting: AcceptanceState = { kind: "accepting", requests: ["request"] };

const completion = Deferred.makeUnsafe<void, Error>();

const blocked = JSON.stringify({
  blocked: true,
  message: "Legacy feed needs reconciliation.",
  episodeCount: 100,
});

const reconciled = JSON.stringify({
  blocked: false,
  policy: "Public feed reconstructed.",
  reconciledAt: time,
  episodeCount: 100,
});

const legacy = migrationState(blocked);

export const publicationSuites: Array<Suite> = [
  {
    name: "release",
    states: {
      prepared: [c("propose", "prepared", () => proposal().status)],
      queued: [
        c(
          "publish",
          "queued",
          () => transitionRelease(prepared, { type: "publish", ...authorization }).status,
        ),
      ],
      scheduled: [
        c(
          "schedule",
          "scheduled",
          () =>
            transitionRelease(proposal(null), {
              type: "schedule",
              ...authorization,
              at: scheduled.at,
            }).status,
        ),
      ],
      publishing: [
        c("activate-imported", "2018-01-02T14:30:00.000Z", () => {
          const release = transitionRelease(queued, {
            type: "activate",
            manifest,
            now,
            originalPublishedAt: "2018-01-02T14:30:00.000Z",
          });

          return release.snapshot.episodes[queued.episodeId ?? ""].publishedAt;
        }),
        c(
          "activate",
          "publishing",
          () => transitionRelease(queued, { type: "activate", manifest, now }).status,
        ),
        c(
          "retry",
          "publishing",
          () => transitionRelease(publishing, { type: "retry-publication" }).status,
        ),
        c(
          "failure",
          "publishing",
          () =>
            transitionRelease(publishing, {
              type: "publication-failed",
              message: "Storage unavailable",
            }).status,
        ),
      ],
      completed: [
        c(
          "commit",
          "completed",
          () => transitionRelease(publishing, { type: "publication-completed", at: time }).status,
        ),
        c("reject-republish", "rejected", () =>
          rejected(
            () => transitionRelease(completed, { type: "publish", ...authorization }),
            /completed/,
          ),
        ),
      ],
      cancelled: [
        c("cancel", "cancelled", () => transitionRelease(queued, { type: "cancel" }).status),
      ],
      conflicted: [
        c(
          "base-changed",
          "conflicted",
          () => transitionRelease(queued, { type: "base-conflicted", message: "Changed" }).status,
        ),
      ],
    } satisfies Record<ReleaseState["status"], Cases>,
  },
  { name: "release-storage", states: validation },
  {
    name: "publisher-plan",
    states: {
      idle: [c("empty", "idle", () => planPublication([], now).kind)],
      waiting: [c("future", "waiting", () => planPublication([scheduled], now).kind)],
      activate: [c("due", "activate", () => planPublication([queued, scheduled], now).kind)],
      resume: [
        c("interrupted", "resume", () => planPublication([publishing, scheduled], now).kind),
      ],
    } satisfies Record<PublicationPlan["kind"], Cases>,
  },
  {
    name: "publisher-alarm",
    states: {
      sleep: [c("idle", "sleep", () => publicationAlarm({ kind: "idle" }, now).kind)],
      arm: [
        c("due", "arm", () => publicationAlarm({ kind: "activate", release: queued }, now).kind),
        c("accepting", "arm", () => idlePublisherAlarm(accepting, now).kind),
      ],
    } satisfies Record<AlarmDecision["kind"], Cases>,
  },
  {
    name: "acceptance",
    states: {
      idle: [
        c(
          "finish",
          "idle",
          () => transitionAcceptance(accepting, { type: "finished", id: "request" }).kind,
        ),
      ],
      accepting: [
        c(
          "start",
          "accepting",
          () => transitionAcceptance({ kind: "idle" }, { type: "started", id: "request" }).kind,
        ),
        c(
          "overlap",
          "accepting",
          () => transitionAcceptance(accepting, { type: "started", id: "other" }).kind,
        ),
      ],
    } satisfies Record<AcceptanceState["kind"], Cases>,
  },
  {
    name: "publisher-run",
    states: {
      idle: [
        c(
          "finish",
          "idle",
          () => transitionPublisherRun({ kind: "running", completion }, { type: "finished" }).kind,
        ),
      ],
      running: [
        c(
          "start",
          "running",
          () => transitionPublisherRun({ kind: "idle" }, { type: "started", completion }).kind,
        ),
        c("duplicate", "rejected", () =>
          rejected(
            () =>
              transitionPublisherRun(
                { kind: "running", completion },
                { type: "started", completion },
              ),
            /running/,
          ),
        ),
      ],
    } satisfies Record<PublisherRunState["kind"], Cases>,
  },
  {
    name: "migration",
    states: {
      "not-required": [c("read", "not-required", () => migrationState(null).kind)],
      blocked: [c("read", "blocked", () => migrationState(blocked).kind)],
      reconciled: [
        c("read", "reconciled", () => migrationState(reconciled).kind),
        c("reconcile", "reconciled", () =>
          transitionMigration(legacy, { type: "reconciled", at: time, episodeCount: 100 }).blocked
            ? "blocked"
            : "reconciled",
        ),
      ],
    } satisfies Record<MigrationState["kind"], Cases>,
  },
];

for (const size of [10, 100, 1000]) {
  const episodes = Object.fromEntries(
    Array.from({ length: size }, (_, i) => [`episode-${i}`, { revision: 1, publishedAt: time }]),
  );

  const large = { generation: 1, show: 1, episodes };
  const queue = Array.from({ length: size }, (_, i) => ({ ...scheduled, id: `release-${i}` }));
  publicationSuites.push({
    name: `publication-scale-${size}`,
    states: {
      publishing: [
        c(
          "clone-manifest",
          "publishing",
          () => transitionRelease(queued, { type: "activate", manifest: large, now }).status,
        ),
      ],
      waiting: [c("sort-queue", "waiting", () => planPublication(queue, now).kind)],
    },
  });
}
