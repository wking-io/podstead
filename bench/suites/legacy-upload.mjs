import { installationStep, transitionStep } from "../../scripts/installation-state.mjs";
import { transitionUpload } from "../../scripts/upload-state.mjs";
import { scenario as c } from "../harness";

const session = { key: "audio", uploadId: "upload", completeUrl: "/complete", abortUrl: "/abort" };

const transferring = { phase: "transferring", session };

const completing = {
  ...transferring,
  phase: "completing",
  parts: [{ partNumber: 1, etag: "one" }],
};

/** @type {import('../harness').Suite[]} */
export const legacyUploadSuites = [
  {
    name: "installation-journal",
    states: {
      pending: [
        c("read", "pending", () => installationStep({ steps: [], started: [] }, "deploy").status),
      ],
      interrupted: [
        c(
          "read",
          "interrupted",
          () => installationStep({ steps: [], started: ["deploy"] }, "deploy").status,
        ),
      ],
      running: [
        c(
          "resume",
          "running",
          () => transitionStep({ status: "interrupted", name: "deploy" }, { type: "start" }).status,
        ),
      ],
      complete: [
        c(
          "finish",
          "complete",
          () => transitionStep({ status: "running", name: "deploy" }, { type: "succeeded" }).status,
        ),
      ],
    },
  },
  {
    name: "legacy-upload",
    states: {
      idle: [
        c("reset", "idle", () => transitionUpload({ phase: "complete" }, { type: "reset" }).phase),
      ],
      opening: [
        c("start", "opening", () => transitionUpload({ phase: "idle" }, { type: "start" }).phase),
      ],
      transferring: [
        c(
          "prepared",
          "transferring",
          () => transitionUpload({ phase: "opening" }, { type: "prepared", session }).phase,
        ),
      ],
      completing: [
        c(
          "parts-sent",
          "completing",
          () =>
            transitionUpload(transferring, { type: "parts-sent", parts: completing.parts }).phase,
        ),
      ],
      submitting: [
        c("uploaded", "submitting", () => transitionUpload(completing, { type: "uploaded" }).phase),
      ],
      complete: [
        c(
          "submitted",
          "complete",
          () =>
            transitionUpload({ ...completing, phase: "submitting" }, { type: "submitted" }).phase,
        ),
      ],
      failed: [
        c("uncertain", "failed", () => transitionUpload(completing, { type: "failed" }).phase),
      ],
    },
  },
];
