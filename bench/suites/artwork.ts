import { initialEditor, transitionEditor } from "../../sites/podstead/src/lifecycle";
import type { EditorWorkflow } from "../../sites/podstead/src/lifecycle";
import { scenario as c } from "../harness";
import type { Cases, Suite } from "../harness";

const loading = transitionEditor(initialEditor, { type: "font-requested" });

const preparing = transitionEditor(initialEditor, { type: "export-requested" });

const mask = { width: 32, height: 32, alpha: new Uint8ClampedArray(1024) };

// Loading a real font and rendering pixels are measured in the browser workload.
export const artworkSuites: Array<Suite> = [
  {
    name: "artwork-wordmark",
    states: {
      loading: [
        c(
          "request",
          "loading",
          () =>
            transitionEditor(initialEditor, { type: "wordmark-requested", attempt: 1 }).wordmark
              .status,
        ),
      ],
      ready: [
        c(
          "loaded",
          "ready",
          () =>
            transitionEditor(initialEditor, { type: "wordmark-loaded", attempt: 0, value: mask })
              .wordmark.status,
        ),
      ],
      failed: [
        c(
          "error",
          "failed",
          () =>
            transitionEditor(initialEditor, {
              type: "wordmark-failed",
              attempt: 0,
              message: "Invalid",
            }).wordmark.status,
        ),
      ],
    } satisfies Record<EditorWorkflow["wordmark"]["status"], Cases>,
  },
  {
    name: "artwork-font",
    states: {
      idle: [
        c(
          "request",
          "loading",
          () => transitionEditor(initialEditor, { type: "font-requested" }).font.status,
        ),
      ],
      loading: [
        c(
          "error",
          "failed",
          () => transitionEditor(loading, { type: "font-failed", message: "Invalid" }).font.status,
        ),
      ],

      failed: [
        c(
          "retry",
          "loading",
          () =>
            transitionEditor(
              { ...initialEditor, font: { status: "failed", value: null, message: "Invalid" } },
              { type: "font-requested" },
            ).font.status,
        ),
      ],
    } satisfies Record<Exclude<EditorWorkflow["font"]["status"], "ready">, Cases>,
  },
  {
    name: "artwork-export",
    states: {
      idle: [
        c(
          "edit",
          "idle",
          () => transitionEditor(initialEditor, { type: "edited" }).exportJob.status,
        ),
      ],
      preparing: [
        c(
          "request",
          "preparing",
          () => transitionEditor(initialEditor, { type: "export-requested" }).exportJob.status,
        ),
      ],
      ready: [
        c(
          "finished",
          "ready",
          () => transitionEditor(preparing, { type: "export-ready" }).exportJob.status,
        ),
      ],
      failed: [
        c(
          "error",
          "failed",
          () =>
            transitionEditor(preparing, { type: "export-failed", message: "Unavailable" }).exportJob
              .status,
        ),
      ],
    } satisfies Record<EditorWorkflow["exportJob"]["status"], Cases>,
  },
  {
    name: "artwork-preview",
    states: {
      waiting: [
        c(
          "wait",
          "waiting",
          () => transitionEditor(initialEditor, { type: "preview-waiting" }).preview.status,
        ),
      ],
      ready: [
        c(
          "rendered",
          "ready",
          () => transitionEditor(initialEditor, { type: "preview-ready" }).preview.status,
        ),
      ],
      failed: [
        c(
          "error",
          "failed",
          () =>
            transitionEditor(initialEditor, { type: "preview-failed", message: "Unavailable" })
              .preview.status,
        ),
      ],
    } satisfies Record<EditorWorkflow["preview"]["status"], Cases>,
  },
];
