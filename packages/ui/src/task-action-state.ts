import type { TaskFeedback, TaskFollowUp, TaskNotice } from "./task-action";

export type TaskOutcome = TaskNotice & { followUp?: ReadonlyArray<TaskFollowUp> };

type Failure = Extract<TaskFeedback, { kind: "error" | "conflict" }>;

export type TaskActionState =
  | { kind: "idle" }
  | { kind: "disposed" }
  | { kind: "command"; id: number; scope: string; message: string }
  | { kind: "follow-up"; id: number; scope: string; message: string; outcome: TaskOutcome }
  | { kind: "complete"; scope: string; notice: TaskNotice }
  | { kind: "failed"; id: number; scope: string; failure: Failure }
  | {
      kind: "recoverable";
      scope: string;
      outcome: TaskOutcome;
      remaining: ReadonlyArray<TaskFollowUp>;
    };

export type TaskActionEvent =
  | { type: "start"; id: number; scope: string; message: string }
  | { type: "command-completed"; id: number; outcome: TaskOutcome | void }
  | { type: "command-failed"; id: number; failure: Failure }
  | { type: "follow-ups-completed"; id: number; remaining: ReadonlyArray<TaskFollowUp> }
  | { type: "retry"; id: number; scope: string; recovery: TaskActionState }
  | { type: "dispose" };

export function taskActionTransition(
  state: TaskActionState,
  event: TaskActionEvent,
): TaskActionState {
  if (event.type === "dispose") {
    return { kind: "disposed" };
  }

  if (state.kind === "disposed") {
    return state;
  }

  switch (event.type) {
    case "start":
      if (state.kind === "command" || state.kind === "follow-up") {
        return state;
      }

      return { kind: "command", id: event.id, scope: event.scope, message: event.message };
    case "command-completed":
      return completeCommand(state, event);
    case "command-failed":
      return state.kind === "command" && state.id === event.id
        ? { kind: "failed", id: event.id, scope: state.scope, failure: event.failure }
        : state;
    case "follow-ups-completed":
      return completeFollowUps(state, event);
    case "retry":
      return retryFollowUps(state, event);
  }
}

function completeCommand(
  state: TaskActionState,
  event: Extract<TaskActionEvent, { type: "command-completed" }>,
): TaskActionState {
  if (state.kind !== "command" || state.id !== event.id) {
    return state;
  }

  if (!event.outcome) {
    return { kind: "idle" };
  }

  return event.outcome.followUp?.length
    ? {
        kind: "follow-up",
        id: event.id,
        scope: state.scope,
        message: state.message,
        outcome: event.outcome,
      }
    : { kind: "complete", scope: state.scope, notice: event.outcome };
}

function completeFollowUps(
  state: TaskActionState,
  event: Extract<TaskActionEvent, { type: "follow-ups-completed" }>,
): TaskActionState {
  if (state.kind !== "follow-up" || state.id !== event.id) {
    return state;
  }

  return event.remaining.length
    ? {
        kind: "recoverable",
        scope: state.scope,
        outcome: state.outcome,
        remaining: event.remaining,
      }
    : { kind: "complete", scope: state.scope, notice: state.outcome };
}

function retryFollowUps(
  state: TaskActionState,
  event: Extract<TaskActionEvent, { type: "retry" }>,
): TaskActionState {
  return state.kind === "recoverable" && state.scope === event.scope && state === event.recovery
    ? {
        kind: "follow-up",
        id: event.id,
        scope: state.scope,
        message: "Retrying…",
        outcome: { ...state.outcome, followUp: state.remaining },
      }
    : state;
}

export function taskActionFeedback(
  state: TaskActionState,
  scope: string,
): TaskFeedback | undefined {
  if (state.kind === "idle" || state.kind === "disposed" || state.scope !== scope) {
    return;
  }

  switch (state.kind) {
    case "command":
      return { kind: "pending", message: state.message };
    case "follow-up":
      return { kind: "pending", message: state.message };
    case "complete":
      return { kind: "notice", ...state.notice };
    case "failed":
      return state.failure;
    case "recoverable":
      return {
        kind: "notice",
        tone: "warning",
        message: [state.outcome.message, ...state.remaining.map((step) => step.failure)].join(" "),
      };
  }
}
