import { useRef, useState } from "react";
import { remoteError } from "@r2cast/contracts";

export type TaskNotice = {
  tone: "success" | "info" | "warning";
  message: string;
};

export type TaskFeedback =
  | ({ kind: "notice" } & TaskNotice)
  | { kind: "pending"; message: string }
  | { kind: "error" | "conflict"; message: string };

export function actionFailure(cause: unknown): TaskFeedback {
  const domain = remoteError(cause);
  const message = domain?.message ?? (cause instanceof Error ? cause.message : "Request failed.");

  return domain?.code === "Conflict"
    ? {
        kind: "conflict",
        message:
          "A newer version was saved. Your edits are still here. Copy them before reloading.",
      }
    : { kind: "error", message };
}

/** One in-flight action, scoped feedback, no ownership of (or resets to) drafts. */
export function useTaskAction() {
  const locked = useRef(false);
  const [state, setState] = useState<{ scope: string; feedback: TaskFeedback } | null>(null);
  const busy = state?.feedback.kind === "pending";

  const run = async (
    scope: string,
    pending: string,
    action: () => Promise<TaskNotice | void>,
    onFailure?: () => void,
  ) => {
    if (locked.current) return;
    locked.current = true;
    setState({ scope, feedback: { kind: "pending", message: pending } });

    try {
      const notice = await action();
      setState(notice ? { scope, feedback: { kind: "notice", ...notice } } : null);
    } catch (error) {
      onFailure?.();
      setState({ scope, feedback: actionFailure(error) });
    } finally {
      locked.current = false;
    }
  };

  return {
    busy,
    run,
    feedbackFor: (scope: string) => (state?.scope === scope ? state.feedback : undefined),
  };
}
