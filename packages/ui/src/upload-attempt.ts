export type UploadAttempt =
  | { kind: "idle" }
  | { kind: "uploading"; source: string; key: string }
  | { kind: "retryable"; source: string; key: string }
  | { kind: "restart-required"; source: string };

export type UploadEvent =
  | { type: "select"; source: string; key: string }
  | { type: "completed"; key: string }
  | { type: "interrupted"; key: string }
  | { type: "conflicted"; key: string };

export function uploadAttemptTransition(state: UploadAttempt, event: UploadEvent): UploadAttempt {
  if (event.type === "select") {
    if (state.kind === "uploading") {
      return state;
    }

    return {
      kind: "uploading",
      source: event.source,
      key: state.kind === "retryable" && state.source === event.source ? state.key : event.key,
    };
  }

  if (state.kind !== "uploading" || state.key !== event.key) {
    return state;
  }

  switch (event.type) {
    case "completed":
      return { kind: "idle" };
    case "interrupted":
      return { ...state, kind: "retryable" };
    case "conflicted":
      return { kind: "restart-required", source: state.source };
  }
}
