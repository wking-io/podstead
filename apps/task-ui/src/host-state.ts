import type { TaskViewContext } from "../../../packages/contracts/src/index";

export type HostState =
  | { kind: "connecting" }
  | { kind: "waiting" }
  | { kind: "ready"; context: TaskViewContext }
  | { kind: "invalid-context" }
  | { kind: "failed" };

export type HostEvent =
  | { type: "connected" }
  | { type: "context-received"; context: TaskViewContext }
  | { type: "invalid-context" }
  | { type: "connection-failed" };

export function hostTransition(state: HostState, event: HostEvent): HostState {
  if (state.kind === "failed") {
    return state;
  }

  switch (event.type) {
    case "connected":
      return state.kind === "connecting" ? { kind: "waiting" } : state;
    case "context-received":
      return { kind: "ready", context: event.context };
    case "invalid-context":
      return { kind: "invalid-context" };
    case "connection-failed":
      return { kind: "failed" };
  }
}
