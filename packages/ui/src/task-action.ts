import { useRef, useState } from "react";
import { remoteError } from "@r2cast/contracts";

export type TaskNotice = {
  tone: "success" | "info" | "warning";
  message: string;
};

export type TaskFollowUp = {
  run: () => Promise<void>;
  failure: string;
};

type TaskOutcome = TaskNotice & { followUp?: ReadonlyArray<TaskFollowUp> };

type ActionState = {
  scope: string;
  feedback: TaskFeedback;
  recovery?: TaskOutcome;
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
        message: `${message} Your edits are still here.`,
      }
    : { kind: "error", message };
}

async function finishTask(scope: string, outcome: TaskOutcome): Promise<ActionState> {
  const failed: Array<TaskFollowUp> = [];

  for (const step of outcome.followUp ?? []) {
    try {
      await step.run();
    } catch {
      failed.push(step);
    }
  }

  if (!failed.length) {
    return { scope, feedback: { kind: "notice", ...outcome } };
  }

  return {
    scope,
    feedback: {
      kind: "notice",
      tone: "warning",
      message: [outcome.message, ...failed.map((step) => step.failure)].join(" "),
    },
    recovery: { ...outcome, followUp: failed },
  };
}

/** A completed command stays successful even when refresh or host delivery fails. */
export function useTaskAction() {
  const locked = useRef(false);
  const [state, setState] = useState<ActionState | null>(null);
  const busy = state?.feedback.kind === "pending";

  const run = async (
    scope: string,
    pending: string,
    action: () => Promise<TaskOutcome | void>,
    onFailure?: () => void,
  ) => {
    if (locked.current) {
      return;
    }

    locked.current = true;
    setState({ scope, feedback: { kind: "pending", message: pending } });

    try {
      const notice = await action();
      setState(notice ? await finishTask(scope, notice) : null);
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
    retryFor: (scope: string) => {
      const recovery = state?.scope === scope ? state.recovery : undefined;

      return recovery ? () => run(scope, "Retrying…", async () => recovery) : undefined;
    },
  };
}
