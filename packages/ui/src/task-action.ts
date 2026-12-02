import { useEffect, useRef, useState } from "react";
import { Schema } from "effect";
import { remoteError } from "@podstead/contracts";
import { taskActionFeedback, taskActionTransition } from "./task-action-state";
import type { TaskActionState, TaskActionEvent, TaskOutcome } from "./task-action-state";

export type TaskNotice = {
  tone: "success" | "info" | "warning";
  message: string;
};

export type TaskFollowUp = {
  run: () => Promise<void>;
  failure: string;
};

export type TaskFeedback =
  | ({ kind: "notice" } & TaskNotice)
  | { kind: "pending"; message: string }
  | { kind: "error" | "conflict"; message: string };

export function actionFailure(
  cause: unknown,
): Extract<TaskFeedback, { kind: "error" | "conflict" }> {
  if (Schema.isSchemaError(cause)) {
    return { kind: "error", message: "Check the form fields and try again." };
  }

  const domain = remoteError(cause);
  const message = domain?.message ?? (cause instanceof Error ? cause.message : "Request failed.");

  return domain?.code === "Conflict"
    ? {
        kind: "conflict",
        message: `${message} Your edits are still here.`,
      }
    : { kind: "error", message };
}

async function finishTask(outcome: TaskOutcome, isCurrent: () => boolean) {
  const failed: Array<TaskFollowUp> = [];

  for (const step of outcome.followUp ?? []) {
    if (!isCurrent()) {
      break;
    }

    try {
      await step.run();
    } catch {
      failed.push(step);
    }
  }

  return failed;
}

export function useTaskAction() {
  const current = useRef<TaskActionState>({ kind: "idle" });
  const [state, setState] = useState<TaskActionState>({ kind: "idle" });
  const sequence = useRef(0);

  useEffect(() => {
    if (current.current.kind === "disposed") {
      current.current = { kind: "idle" };
    }

    return () => {
      current.current = taskActionTransition(current.current, { type: "dispose" });
    };
  }, []);

  const send = (event: TaskActionEvent) => {
    const next = taskActionTransition(current.current, event);

    if (next !== current.current) {
      current.current = next;
      setState(next);
    }

    return next;
  };

  const followUp = async (pending: TaskActionState, id: number) => {
    if (pending.kind !== "follow-up" || pending.id !== id) {
      return;
    }

    const remaining = await finishTask(pending.outcome, () => current.current === pending);
    send({ type: "follow-ups-completed", id: pending.id, remaining });
  };

  const run = async (
    scope: string,
    pending: string,
    action: () => Promise<TaskOutcome | void>,
    onFailure?: () => void,
  ) => {
    const id = ++sequence.current;
    const started = send({ type: "start", id, scope, message: pending });

    if (started.kind !== "command" || started.id !== id) {
      return;
    }

    try {
      const outcome = await action();
      await followUp(send({ type: "command-completed", id, outcome }), id);
    } catch (error) {
      const failed = send({ type: "command-failed", id, failure: actionFailure(error) });

      if (failed.kind === "failed" && failed.id === id) {
        onFailure?.();
      }
    }
  };

  return {
    busy: state.kind === "command" || state.kind === "follow-up",
    run,
    feedbackFor: (scope: string) => taskActionFeedback(state, scope),
    retryFor: (scope: string) =>
      state.kind === "recoverable" && state.scope === scope
        ? async () => {
            const id = ++sequence.current;
            await followUp(send({ type: "retry", id, scope, recovery: state }), id);
          }
        : undefined,
  };
}
