import { taskActionTransition as action } from "../../packages/ui/src/task-action-state";
import type { TaskActionState } from "../../packages/ui/src/task-action-state";
import {
  contentLoadTransition as content,
  distributionLoadTransition as distribution,
} from "../../apps/task-ui/src/task-load-state";
import type {
  ContentLoadState,
  DistributionLoadState,
} from "../../apps/task-ui/src/task-load-state";
import { uploadAttemptTransition as upload } from "../../packages/ui/src/upload-attempt";
import type { UploadAttempt } from "../../packages/ui/src/upload-attempt";
import { hostTransition as host } from "../../apps/task-ui/src/host-state";
import type { HostState } from "../../apps/task-ui/src/host-state";
import { scenario as c } from "../harness";
import type { Cases, Suite } from "../harness";
import { show, report } from "../fixtures";

const start = { type: "start" as const, id: 1, scope: "task", message: "Saving…" };

const command = action({ kind: "idle" }, start);

const followUp = [{ run: async () => {}, failure: "Unavailable" }];

const following = action(command, {
  type: "command-completed",
  id: 1,
  outcome: { tone: "success", message: "Saved.", followUp },
});

const recovery = action(following, { type: "follow-ups-completed", id: 1, remaining: followUp });

const loading = { kind: "loading" as const, request: 1 };

const ready = content(loading, { type: "loaded", request: 1, show, permissions: [] });

const source = {
  kind: "uploading" as const,
  key: "one",
  source: "audio",
  fileName: "audio.mp3",
  progress: null,
};

const context = { slug: "benchmark-show", view: "show-setup" as const };

export const uiSuites: Array<Suite> = [
  {
    name: "task-action",
    states: {
      idle: [
        c(
          "no-notice",
          "idle",
          () => action(command, { type: "command-completed", id: 1, outcome: undefined }).kind,
        ),
      ],
      command: [
        c("start", "command", () => action({ kind: "idle" }, start).kind),
        c(
          "stale",
          "command",
          () =>
            action(command, {
              type: "command-failed",
              id: 99,
              failure: { kind: "error", message: "Late" },
            }).kind,
        ),
      ],
      "follow-up": [
        c(
          "command-saved",
          "follow-up",
          () =>
            action(command, {
              type: "command-completed",
              id: 1,
              outcome: { tone: "success", message: "Saved.", followUp },
            }).kind,
        ),
        c(
          "retry",
          "follow-up",
          () => action(recovery, { type: "retry", id: 2, scope: "task", recovery }).kind,
        ),
      ],
      recoverable: [
        c(
          "follow-up-failed",
          "recoverable",
          () =>
            action(following, { type: "follow-ups-completed", id: 1, remaining: followUp }).kind,
        ),
      ],
      complete: [
        c(
          "finished",
          "complete",
          () => action(following, { type: "follow-ups-completed", id: 1, remaining: [] }).kind,
        ),
      ],
      failed: [
        c(
          "command-failed",
          "failed",
          () =>
            action(command, {
              type: "command-failed",
              id: 1,
              failure: { kind: "error", message: "Offline" },
            }).kind,
        ),
      ],
      disposed: [
        c("dispose", "disposed", () => action(command, { type: "dispose" }).kind),
        c("late", "disposed", () => action({ kind: "disposed" }, start).kind),
      ],
    } satisfies Record<TaskActionState["kind"], Cases>,
  },
  {
    name: "content-load",
    states: {
      inactive: [
        c("cancel", "inactive", () => content(loading, { type: "cancel", request: 1 }).kind),
      ],
      loading: [
        c(
          "start",
          "loading",
          () => content({ kind: "inactive", request: 0 }, { type: "load", request: 1 }).kind,
        ),
      ],
      missing: [
        c(
          "not-found",
          "missing",
          () => content(loading, { type: "missing", request: 1, permissions: [] }).kind,
        ),
      ],
      ready: [
        c(
          "loaded",
          "ready",
          () => content(loading, { type: "loaded", request: 1, show, permissions: [] }).kind,
        ),
        c(
          "save-with-new-edits",
          "ready",
          () =>
            content(ready, {
              type: "saved",
              request: 1,
              previous: { ...show },
              show: { ...show, revision: 2 },
            }).kind,
        ),
      ],
      failed: [
        c(
          "load-error",
          "failed",
          () => content(loading, { type: "failed", request: 1, message: "Offline" }).kind,
        ),
      ],
    } satisfies Record<ContentLoadState["kind"], Cases>,
  },
  {
    name: "distribution-load",
    states: {
      inactive: [
        c("cancel", "inactive", () => distribution(loading, { type: "cancel", request: 1 }).kind),
      ],
      loading: [
        c(
          "start",
          "loading",
          () => distribution({ kind: "inactive", request: 0 }, { type: "load", request: 1 }).kind,
        ),
      ],
      ready: [
        c(
          "loaded",
          "ready",
          () => distribution(loading, { type: "loaded", request: 1, report, canSave: true }).kind,
        ),
        c(
          "refresh",
          "ready",
          () =>
            distribution(
              { kind: "ready", request: 1, report, canSave: true },
              { type: "checks-refreshed", request: 1, report },
            ).kind,
        ),
      ],
      failed: [
        c(
          "load-error",
          "failed",
          () => distribution(loading, { type: "failed", request: 1, message: "Offline" }).kind,
        ),
      ],
    } satisfies Record<DistributionLoadState["kind"], Cases>,
  },
  {
    name: "upload-selection",
    states: {
      idle: [c("complete", "idle", () => upload(source, { type: "completed", key: "one" }).kind)],
      uploading: [
        c(
          "select",
          "uploading",
          () =>
            upload(
              { kind: "idle" },
              { type: "select", source: "audio", key: "one", fileName: "audio.mp3" },
            ).kind,
        ),
        c(
          "progress",
          "uploading",
          () =>
            upload(source, {
              type: "progress",
              key: "one",
              progress: {
                completedParts: 1,
                totalParts: 2,
                uploadedBytes: 8,
                totalBytes: 16,
                partNumber: 1,
              },
            }).kind,
        ),
        c(
          "retry",
          "uploading",
          () =>
            upload(
              { kind: "retryable", source: "audio", key: "one" },
              { type: "select", source: "audio", key: "two", fileName: "audio.mp3" },
            ).kind,
        ),
      ],
      retryable: [
        c(
          "interrupted",
          "retryable",
          () => upload(source, { type: "interrupted", key: "one" }).kind,
        ),
      ],
      "restart-required": [
        c(
          "terminal-conflict",
          "restart-required",
          () => upload(source, { type: "conflicted", key: "one" }).kind,
        ),
      ],
    } satisfies Record<UploadAttempt["kind"], Cases>,
  },
  {
    name: "inline-host",
    states: {
      connecting: [
        c(
          "invalid-context",
          "invalid-context",
          () => host({ kind: "connecting" }, { type: "invalid-context" }).kind,
        ),
      ],
      waiting: [
        c("connected", "waiting", () => host({ kind: "connecting" }, { type: "connected" }).kind),
      ],
      ready: [
        c(
          "context",
          "ready",
          () => host({ kind: "waiting" }, { type: "context-received", context }).kind,
        ),
      ],
      "invalid-context": [
        c(
          "recover",
          "ready",
          () => host({ kind: "invalid-context" }, { type: "context-received", context }).kind,
        ),
      ],
      failed: [
        c(
          "connection-failed",
          "failed",
          () => host({ kind: "connecting" }, { type: "connection-failed" }).kind,
        ),
        c(
          "terminal",
          "failed",
          () => host({ kind: "failed" }, { type: "context-received", context }).kind,
        ),
      ],
    } satisfies Record<HostState["kind"], Cases>,
  },
];
