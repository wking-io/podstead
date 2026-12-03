export type UploadProgressEvent = {
  readonly completedParts: number;
  readonly totalParts: number;
  readonly uploadedBytes: number;
  readonly totalBytes: number;
  readonly partNumber: number;
};

export type UploadOptions = {
  readonly onProgress?: (progress: UploadProgressEvent) => void;
  readonly signal?: AbortSignal;
};

export function formatUploadProgress(progress: UploadProgressEvent | null | undefined) {
  if (!progress || progress.totalParts <= 0) {
    return "Uploading… Keep this view open.";
  }

  const percent =
    progress.totalBytes > 0
      ? Math.min(100, Math.round((progress.uploadedBytes / progress.totalBytes) * 100))
      : 0;

  return `Uploading ${percent}%… Keep this view open.`;
}

export type UploadAttempt =
  | { kind: "idle" }
  | {
      kind: "uploading";
      source: string;
      key: string;
      fileName: string;
      progress: UploadProgressEvent | null;
    }
  | { kind: "retryable"; source: string; key: string }
  | { kind: "restart-required"; source: string };

export type UploadEvent =
  | { type: "select"; source: string; key: string; fileName: string }
  | { type: "progress"; key: string; progress: UploadProgressEvent }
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
      fileName: event.fileName,
      progress: null,
    };
  }

  if (state.kind !== "uploading" || state.key !== event.key) {
    return state;
  }

  switch (event.type) {
    case "progress":
      return { ...state, progress: event.progress };
    case "completed":
      return { kind: "idle" };
    case "interrupted":
      return { kind: "retryable", source: state.source, key: state.key };
    case "conflicted":
      return { kind: "restart-required", source: state.source };
  }
}
