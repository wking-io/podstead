import {
  initialNavigation,
  transitionNavigation,
  transitionMutation,
  transitionTransfer,
  transitionAuthentication,
  transitionMetadata,
} from "../../public/studio-state.js";
import { scenario as c, rejected } from "../harness";

const loading = transitionNavigation(initialNavigation, { type: "show-requested", slug: "show" });

const ready = transitionNavigation(loading, {
  type: "show-loaded",
  attempt: 1,
  data: { episodes: [] },
});

const request = transitionNavigation(ready, { type: "distribution-requested", slug: "show" });

const user = { email: "benchmark@example.com" };

/** @type {import('../harness').Suite[]} */
export const studioSuites = [
  {
    name: "studio-navigation",
    states: {
      home: [c("home", "home", () => transitionNavigation(ready, { type: "home" }).page.kind)],
      episodes: [
        c(
          "loaded",
          "episodes",
          () =>
            transitionNavigation(loading, {
              type: "show-loaded",
              attempt: 1,
              data: { episodes: [] },
            }).page.kind,
        ),
      ],
      distribution: [
        c(
          "loaded",
          "distribution",
          () =>
            transitionNavigation(request, {
              type: "distribution-loaded",
              attempt: request.revision,
              data: { providers: [] },
            }).page.kind,
        ),
      ],
    },
  },
  {
    name: "studio-request",
    states: {
      idle: [
        c("home", "idle", () => transitionNavigation(loading, { type: "home" }).request.phase),
      ],
      loading: [
        c(
          "request",
          "loading",
          () =>
            transitionNavigation(initialNavigation, { type: "show-requested", slug: "show" })
              .request.phase,
        ),
        c(
          "stale",
          "loading",
          () =>
            transitionNavigation(loading, {
              type: "show-loaded",
              attempt: 99,
              data: { episodes: [] },
            }).request.phase,
        ),
      ],
      failed: [
        c(
          "error",
          "failed",
          () => transitionNavigation(loading, { type: "load-failed", attempt: 1 }).request.phase,
        ),
      ],
    },
  },
  {
    name: "studio-mutation",
    states: {
      idle: [
        c("start", "working", () => transitionMutation({ phase: "idle" }, { type: "start" }).phase),
      ],
      working: [
        c("double-submit", "rejected", () =>
          rejected(() => transitionMutation({ phase: "working" }, { type: "start" }), /working/),
        ),
      ],
      succeeded: [
        c(
          "finish",
          "succeeded",
          () => transitionMutation({ phase: "working" }, { type: "succeeded" }).phase,
        ),
      ],
      failed: [
        c(
          "error",
          "failed",
          () => transitionMutation({ phase: "working" }, { type: "failed" }).phase,
        ),
      ],
    },
  },
  {
    name: "studio-transfer",
    states: {
      uploading: [
        c(
          "parts-sent",
          "completing",
          () => transitionTransfer({ phase: "uploading" }, { type: "complete" }).phase,
        ),
      ],
      completing: [
        c(
          "interrupted",
          "failed",
          () => transitionTransfer({ phase: "completing" }, { type: "failed" }).phase,
        ),
      ],
      ready: [
        c(
          "confirmed",
          "ready",
          () => transitionTransfer({ phase: "completing" }, { type: "confirmed" }).phase,
        ),
      ],
      failed: [
        c(
          "error",
          "failed",
          () => transitionTransfer({ phase: "uploading" }, { type: "failed" }).phase,
        ),
      ],
    },
  },
  {
    name: "studio-authentication",
    states: {
      loading: [
        c(
          "anonymous",
          "signed-out",
          () =>
            transitionAuthentication(
              { phase: "loading" },
              { type: "received", session: { user: null } },
            ).phase,
        ),
      ],
      authenticated: [
        c(
          "received",
          "authenticated",
          () =>
            transitionAuthentication({ phase: "loading" }, { type: "received", session: { user } })
              .phase,
        ),
      ],
      "signed-out": [
        c(
          "expired",
          "signed-out",
          () =>
            transitionAuthentication(
              { phase: "authenticated", session: { user } },
              { type: "expired" },
            ).phase,
        ),
      ],
    },
  },
  {
    name: "audio-metadata",
    states: {
      idle: [
        c(
          "start",
          "loading",
          () => transitionMetadata({ phase: "idle", attempt: 0 }, { type: "started" }).phase,
        ),
      ],
      loading: [
        c(
          "restart",
          "loading",
          () => transitionMetadata({ phase: "loading", attempt: 1 }, { type: "started" }).phase,
        ),
      ],
      loaded: [
        c(
          "loaded",
          "loaded",
          () =>
            transitionMetadata({ phase: "loading", attempt: 1 }, { type: "loaded", attempt: 1 })
              .phase,
        ),
      ],
      failed: [
        c(
          "error",
          "failed",
          () =>
            transitionMetadata({ phase: "loading", attempt: 1 }, { type: "failed", attempt: 1 })
              .phase,
        ),
      ],
      "timed-out": [
        c(
          "timeout",
          "timed-out",
          () =>
            transitionMetadata({ phase: "loading", attempt: 1 }, { type: "timed-out", attempt: 1 })
              .phase,
        ),
      ],
      cancelled: [
        c(
          "cancel",
          "cancelled",
          () => transitionMetadata({ phase: "loading", attempt: 1 }, { type: "cancelled" }).phase,
        ),
      ],
    },
  },
];
