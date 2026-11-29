import assert from "node:assert/strict";
import { test } from "node:test";
import { tsImport } from "tsx/esm/api";
import { installationStep, transitionStep, recordStep } from "../scripts/installation-state.mjs";
import { transitionUpload, abortableUpload } from "../scripts/upload-state.mjs";
import {
  initialNavigation,
  transitionNavigation,
  transitionMutation,
  transitionTransfer,
  transitionMetadata,
  transitionAuthentication,
} from "../public/studio-state.js";

const { transitionInstallation } = await tsImport(
  "../packages/cli/src/install.ts",
  import.meta.url,
);

const { transitionHealth } = await tsImport("../packages/cli/src/health.ts", import.meta.url);

const { initialEditor, transitionEditor } = await tsImport(
  "../sites/podstead/src/lifecycle.ts",
  import.meta.url,
);

await test("installation journals resume interrupted work and never rerun completed steps", () => {
  const journal = { started: [], steps: [] };
  const pending = installationStep(journal, "deploy");
  assert.throws(() => transitionStep(pending, { type: "succeeded" }));
  const running = transitionStep(pending, { type: "start" });
  recordStep(journal, running);
  const restored = installationStep(structuredClone(journal), "deploy");
  assert.equal(restored.status, "interrupted");
  const resumed = transitionStep(restored, { type: "start" });
  const complete = transitionStep(resumed, { type: "succeeded" });
  recordStep(journal, complete);
  recordStep(journal, complete);
  assert.deepEqual(journal, { started: ["deploy"], steps: ["deploy"] });
  assert.throws(() => transitionStep(installationStep(journal, "deploy"), { type: "start" }));
});

await test("planning cannot report an applied installation and apply requires owner health verification", () => {
  const planned = transitionInstallation({ status: "planning" }, { type: "exited", code: 0 });
  assert.equal(planned.status, "planned");
  assert.throws(() => transitionInstallation(planned, { type: "healthy" }));
  assert.throws(() => transitionInstallation({ status: "applying" }, { type: "healthy" }));
  const checking = transitionInstallation({ status: "applying" }, { type: "exited", code: 0 });
  assert.equal(checking.status, "checking");
  assert.equal(transitionInstallation(checking, { type: "healthy" }).status, "ready");
  const failed = transitionInstallation({ status: "applying" }, { type: "exited", code: 1 });
  assert.throws(() => transitionInstallation(failed, { type: "healthy" }));
});

await test("deployment retries cannot skip discovery or turn an unprotected owner route into ready", () => {
  const discovery = { phase: "discovery", attempt: 1 };
  assert.throws(() => transitionHealth(discovery, { type: "protected" }, 2));
  const owner = transitionHealth(discovery, { type: "discovered" }, 2);
  const waiting = transitionHealth(owner, { type: "unavailable", detail: "unreachable" }, 2);
  const retry = transitionHealth(waiting, { type: "retry" }, 2);
  assert.deepEqual(retry, { phase: "discovery", attempt: 2 });
  assert.equal(transitionHealth(retry, { type: "unavailable", detail: "DNS" }, 2).phase, "failed");
  const failure = transitionHealth(owner, { type: "unprotected" }, 2);
  assert.throws(() => transitionHealth(failure, { type: "protected" }, 2));
});

await test("legacy uploads abort only before the completion boundary and retain uncertain receipts", () => {
  const opening = transitionUpload({ phase: "idle" }, { type: "start" });
  assert.throws(() => transitionUpload(opening, { type: "submitted" }));

  const session = {
    key: "audio",
    uploadId: "upload",
    completeUrl: "/complete",
    abortUrl: "/abort",
  };

  const transferring = transitionUpload(opening, { type: "prepared", session });
  assert.equal(abortableUpload(transitionUpload(transferring, { type: "failed" })), true);
  const parts = [{ partNumber: 1, etag: "part" }];
  const completing = transitionUpload(transferring, { type: "parts-sent", parts });
  const uncertain = transitionUpload(completing, { type: "failed" });
  assert.equal(abortableUpload(uncertain), false);
  assert.deepEqual(uncertain.session, session);
  assert.deepEqual(uncertain.parts, parts);
  const submitting = transitionUpload(completing, { type: "uploaded" });
  assert.equal(abortableUpload(transitionUpload(submitting, { type: "failed" })), false);
  const complete = transitionUpload(submitting, { type: "submitted" });
  assert.throws(() => transitionUpload(complete, { type: "failed" }));
  assert.deepEqual(transitionUpload(complete, { type: "reset" }), { phase: "idle" });
});

await test("studio navigation rejects late responses after another show, home, or expired authentication", () => {
  const a = transitionNavigation(initialNavigation, { type: "show-requested", slug: "a" });
  const b = transitionNavigation(a, { type: "show-requested", slug: "b" });
  const late = { type: "show-loaded", attempt: a.revision, data: { episodes: [] } };
  assert.equal(transitionNavigation(b, late), b);

  const ready = transitionNavigation(b, {
    type: "show-loaded",
    attempt: b.revision,
    data: { episodes: [{ id: "b" }] },
  });

  assert.equal(ready.page.slug, "b");
  assert.deepEqual(ready.page.episodes, [{ id: "b" }]);

  for (const type of ["home", "signed-out"]) {
    const left = transitionNavigation(b, { type });
    assert.equal(transitionNavigation(left, { ...late, attempt: b.revision }), left);
  }
});

await test("studio mutations reject double submission and stale audio metadata cannot alter the new file", () => {
  const working = transitionMutation({ phase: "idle" }, { type: "start" });
  assert.throws(() => transitionMutation(working, { type: "start" }));
  assert.equal(transitionMutation(working, { type: "failed" }).phase, "failed");
  const first = transitionMetadata({ phase: "idle", attempt: 0 }, { type: "started" });
  const second = transitionMetadata(first, { type: "started" });
  assert.equal(transitionMetadata(second, { type: "loaded", attempt: first.attempt }), second);
  const closed = transitionMetadata(second, { type: "cancelled" });
  assert.equal(transitionMetadata(closed, { type: "loaded", attempt: second.attempt }), closed);
  const completing = transitionTransfer({ phase: "uploading" }, { type: "complete" });
  assert.equal(transitionTransfer(completing, { type: "failed" }).interrupted, "completing");
});

await test("editor ignores obsolete wordmarks and preserves the export lock while settings change", () => {
  const first = transitionEditor(initialEditor, { type: "wordmark-requested", attempt: 1 });
  const second = transitionEditor(first, { type: "wordmark-requested", attempt: 2 });
  assert.equal(
    transitionEditor(second, { type: "wordmark-failed", attempt: 1, message: "late" }),
    second,
  );
  const preparing = transitionEditor(second, { type: "export-requested" });
  assert.throws(() => transitionEditor(preparing, { type: "export-requested" }));
  const edited = transitionEditor(preparing, { type: "edited" });
  assert.equal(edited.exportJob.status, "preparing");
  const ready = transitionEditor(edited, { type: "export-ready" });
  assert.equal(transitionEditor(ready, { type: "edited" }).exportJob.status, "idle");
});

await test("font failures leave the previous font available and permit retry", () => {
  const loading = transitionEditor(initialEditor, { type: "font-requested" });
  assert.throws(() => transitionEditor(loading, { type: "font-requested" }));
  const failed = transitionEditor(loading, { type: "font-failed", message: "invalid font" });
  assert.equal(failed.font.value, null);
  assert.equal(transitionEditor(failed, { type: "font-requested" }).font.status, "loading");
  assert.throws(() => transitionEditor(failed, { type: "font-failed", message: "late failure" }));
});

await test("expired studio authentication clears the authenticated identity", () => {
  const expired = transitionAuthentication(
    {
      phase: "authenticated",
      session: { configured: true, mode: "access", user: { email: "owner@example.com" } },
    },
    { type: "expired" },
  );

  assert.equal(expired.phase, "signed-out");
  assert.equal(expired.session.user, null);
});
