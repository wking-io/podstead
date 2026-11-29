import type { Mask } from "./engine";

export type LoadedFont = { family: string; name: string; face: FontFace };

type Wordmark =
  | { status: "loading"; attempt: number }
  | { status: "ready"; attempt: number; value: Mask }
  | { status: "failed"; attempt: number; message: string };

type FontLoad =
  | { status: "idle"; value: null }
  | { status: "loading"; value: LoadedFont | null }
  | { status: "ready"; value: LoadedFont }
  | { status: "failed"; value: LoadedFont | null; message: string };

type ExportJob =
  | { status: "idle" }
  | { status: "preparing" }
  | { status: "ready" }
  | { status: "failed"; message: string };

export type EditorWorkflow = {
  wordmark: Wordmark;
  font: FontLoad;
  exportJob: ExportJob;
  preview: { status: "waiting" | "ready" } | { status: "failed"; message: string };
};

export type EditorEvent =
  | { type: "wordmark-requested"; attempt: number }
  | { type: "wordmark-loaded"; attempt: number; value: Mask }
  | { type: "wordmark-failed"; attempt: number; message: string }
  | { type: "font-requested" }
  | { type: "font-loaded"; value: LoadedFont }
  | { type: "font-failed"; message: string }
  | { type: "export-requested" }
  | { type: "export-ready" }
  | { type: "edited" }
  | { type: "export-failed"; message: string }
  | { type: "preview-waiting" | "preview-ready" }
  | { type: "preview-failed"; message: string };

export const initialEditor: EditorWorkflow = {
  wordmark: { status: "loading", attempt: 0 },
  font: { status: "idle", value: null },
  exportJob: { status: "idle" },
  preview: { status: "waiting" },
};

export function transitionEditor(state: EditorWorkflow, event: EditorEvent): EditorWorkflow {
  switch (event.type) {
    case "wordmark-requested":
      return { ...state, wordmark: { status: "loading", attempt: event.attempt } };
    case "wordmark-loaded":
    case "wordmark-failed":
      if (state.wordmark.status !== "loading" || state.wordmark.attempt !== event.attempt) {
        return state;
      }

      return {
        ...state,
        wordmark:
          event.type === "wordmark-loaded"
            ? { status: "ready", attempt: event.attempt, value: event.value }
            : { status: "failed", attempt: event.attempt, message: event.message },
      };
    case "font-requested":
    case "font-loaded":
    case "font-failed":
      return { ...state, font: transitionFont(state.font, event) };
    case "export-requested":
    case "export-ready":
    case "export-failed":
    case "edited":
      return { ...state, exportJob: transitionExport(state.exportJob, event) };
    case "preview-waiting":
      return { ...state, preview: { status: "waiting" } };
    case "preview-ready":
      return { ...state, preview: { status: "ready" } };
    case "preview-failed":
      return { ...state, preview: { status: "failed", message: event.message } };
  }
}

function transitionFont(
  state: FontLoad,
  event: Extract<EditorEvent, { type: "font-requested" | "font-loaded" | "font-failed" }>,
): FontLoad {
  if (event.type === "font-requested") {
    if (state.status === "loading") {
      throw new Error("A font is already loading.");
    }

    return { status: "loading", value: state.value };
  }

  if (state.status !== "loading") {
    throw new Error("No font is loading.");
  }

  return event.type === "font-loaded"
    ? { status: "ready", value: event.value }
    : { status: "failed", value: state.value, message: event.message };
}

function transitionExport(
  state: ExportJob,
  event: Extract<
    EditorEvent,
    { type: "export-requested" | "export-ready" | "export-failed" | "edited" }
  >,
): ExportJob {
  if (event.type === "edited") {
    return state.status === "preparing" ? state : { status: "idle" };
  }

  if (event.type === "export-requested" && state.status !== "preparing") {
    return { status: "preparing" };
  }

  if (state.status === "preparing" && event.type !== "export-requested") {
    return event.type === "export-ready"
      ? { status: "ready" }
      : { status: "failed", message: event.message };
  }

  throw new Error(`Cannot ${event.type} while export is ${state.status}.`);
}
