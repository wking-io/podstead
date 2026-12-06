import { taskActionTransition as action } from "../../packages/ui/src/task-action-state";
import type { TaskActionState } from "../../packages/ui/src/task-action-state";
import { uploadAttemptTransition as upload } from "../../packages/ui/src/upload-attempt";
import type { UploadAttempt } from "../../packages/ui/src/upload-attempt";
import { scenario as c } from "../harness";
import type { Cases, Suite } from "../harness";

const start = { type: "start" as const, id: 1, scope: "task", message: "Saving…" };

const command = action({ kind: "idle" }, start);

const followUp = [{ run: async () => {}, failure: "Unavailable" }];

const following = action(command, {
  type: "command-completed",
  id: 1,
  outcome: { tone: "success", message: "Saved.", followUp },
});

const recovery = action(following, { type: "follow-ups-completed", id: 1, remaining: followUp });

const source = {
  kind: "uploading" as const,
  key: "one",
  source: "audio",
  fileName: "audio.mp3",
  progress: null,
};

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
];
