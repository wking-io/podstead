import { test } from "node:test";
import assert from "node:assert/strict";
import { Schema } from "effect";
import { tsImport } from "tsx/esm/api";

const { taskActionTransition, taskActionFeedback } = await tsImport(
  "../packages/ui/src/task-action-state.ts",
  import.meta.url,
);

const { contentLoadTransition, distributionLoadTransition } = await tsImport(
  "../apps/task-ui/src/task-load-state.ts",
  import.meta.url,
);

const { uploadAttemptTransition } = await tsImport(
  "../packages/ui/src/upload-attempt.ts",
  import.meta.url,
);

const { hostTransition } = await tsImport("../apps/task-ui/src/host-state.ts", import.meta.url);

const { Show, DistributionReport } = await tsImport(
  "../packages/contracts/src/index.ts",
  import.meta.url,
);

const { TaskViewContext } = await tsImport("../apps/task-ui/src/context.ts", import.meta.url);

const show = Schema.decodeUnknownSync(Show)({
  slug: "machine-show",
  title: "Original",
  revision: 1,
});

const idle = { kind: "idle" };

const start = { type: "start", id: 1, scope: "task", message: "Saving…" };

await test("action machine rejects overlapping commands, stale completions, and events after disposal", () => {
  const running = taskActionTransition(idle, start);
  assert.equal(taskActionTransition(running, { ...start, id: 2 }), running);
  assert.equal(
    taskActionTransition(running, { type: "command-completed", id: 99, outcome: undefined }),
    running,
  );
  const disposed = taskActionTransition(running, { type: "dispose" });
  assert.equal(
    taskActionTransition(disposed, {
      type: "command-completed",
      id: 1,
      outcome: { tone: "success", message: "Saved." },
    }),
    disposed,
  );
  assert.equal(taskActionTransition(disposed, { ...start, id: 3 }), disposed);
  assert.equal(taskActionFeedback(disposed, "task"), undefined);
});

await test("action recovery retries only failed follow-ups and rejects stale retry closures", () => {
  const successful = { run: async () => {}, failure: "First unavailable." };
  const failed = { run: async () => {}, failure: "Second unavailable." };
  const running = taskActionTransition(idle, start);

  const following = taskActionTransition(running, {
    type: "command-completed",
    id: 1,
    outcome: { tone: "success", message: "Saved.", followUp: [successful, failed] },
  });

  const recovery = taskActionTransition(following, {
    type: "follow-ups-completed",
    id: 1,
    remaining: [failed],
  });

  assert.deepEqual(taskActionFeedback(recovery, "task"), {
    kind: "notice",
    tone: "warning",
    message: "Saved. Second unavailable.",
  });
  const retry = taskActionTransition(recovery, { type: "retry", id: 2, scope: "task", recovery });
  assert.equal(retry.kind, "follow-up");
  assert.deepEqual(retry.outcome.followUp, [failed]);
  assert.equal(taskActionTransition(retry, { ...start, id: 3 }), retry);
  const done = taskActionTransition(retry, { type: "follow-ups-completed", id: 2, remaining: [] });
  assert.equal(done.kind, "complete");
  assert.equal(taskActionTransition(done, { type: "retry", id: 4, scope: "task", recovery }), done);
});

await test("failed commands cannot enter follow-up recovery and a new command clears old feedback", () => {
  const running = taskActionTransition(idle, start);

  const failed = taskActionTransition(running, {
    type: "command-failed",
    id: 1,
    failure: { kind: "error", message: "Offline" },
  });

  assert.equal(
    taskActionTransition(failed, { type: "retry", id: 2, scope: "task", recovery: failed }),
    failed,
  );
  const restarted = taskActionTransition(failed, { ...start, id: 3, scope: "other" });
  assert.equal(taskActionFeedback(restarted, "task"), undefined);
  assert.deepEqual(taskActionFeedback(restarted, "other"), { kind: "pending", message: "Saving…" });
});

await test("content load ignores superseded results and only creates a missing podcast", () => {
  const first = contentLoadTransition(
    { kind: "inactive", request: 0 },
    { type: "load", request: 1 },
  );

  const second = contentLoadTransition(first, { type: "load", request: 2 });
  assert.equal(
    contentLoadTransition(second, { type: "loaded", request: 1, show, permissions: [] }),
    second,
  );
  assert.equal(contentLoadTransition(second, { type: "created", request: 2, show }), second);

  const missing = contentLoadTransition(second, {
    type: "missing",
    request: 2,
    permissions: ["create_podcast"],
  });

  const ready = contentLoadTransition(missing, { type: "created", request: 2, show });
  assert.equal(ready.kind, "ready");
  assert.equal(ready.show, show);
  assert.equal(
    contentLoadTransition(ready, { type: "missing", request: 2, permissions: [] }),
    ready,
  );
  const cancelled = contentLoadTransition(ready, { type: "cancel", request: 2 });
  assert.equal(
    contentLoadTransition(cancelled, { type: "loaded", request: 2, show, permissions: [] }),
    cancelled,
  );
});

await test("saving a show advances its revision without overwriting newer form edits", () => {
  const ready = contentLoadTransition(
    { kind: "loading", request: 1 },
    { type: "loaded", request: 1, show, permissions: ["save_podcast"] },
  );

  const edited = contentLoadTransition(ready, {
    type: "edited",
    request: 1,
    show: { ...show, title: "Typed during save" },
  });

  const saved = contentLoadTransition(edited, {
    type: "saved",
    request: 1,
    previous: show,
    show: { ...show, revision: 2 },
  });

  assert.equal(saved.show.title, "Typed during save");
  assert.equal(saved.show.revision, 2);
});

const report = Schema.decodeUnknownSync(DistributionReport)({
  feedUrl: "https://example.com/feed.xml",
  title: "Show",
  ownerEmail: "owner@example.com",
  ready: false,
  checkedAt: "2026-11-28T00:00:00Z",
  scope: "test",
  checks: [],
  providers: [
    {
      id: "apple",
      name: "Apple",
      mode: "guided",
      submitUrl: "https://example.com",
      instructions: [],
      helpUrl: "https://example.com",
      record: {
        provider: "apple",
        revision: 1,
        source: "owner",
        status: "not_submitted",
        listingUrl: "",
        notes: "Saved",
        feedUrl: "https://example.com/feed.xml",
        updatedAt: null,
        checkedAt: null,
        lastError: null,
        pendingUntil: null,
      },
    },
  ],
});

await test("distribution readiness refresh retains saved revisions and rejects old-session writes", () => {
  const ready = distributionLoadTransition(
    { kind: "loading", request: 1 },
    { type: "loaded", request: 1, report, canSave: true },
  );

  const changed = {
    ...report,
    ready: true,
    providers: report.providers.map((provider) => ({
      ...provider,
      record: { ...provider.record, revision: 9, notes: "Another tab" },
    })),
  };

  const refreshed = distributionLoadTransition(ready, {
    type: "checks-refreshed",
    request: 1,
    report: changed,
  });

  assert.equal(refreshed.report.ready, true);
  assert.equal(refreshed.report.providers[0].record.revision, 1);
  const newer = distributionLoadTransition(refreshed, { type: "load", request: 2 });
  assert.equal(
    distributionLoadTransition(newer, {
      type: "record-saved",
      request: 1,
      id: "apple",
      record: report.providers[0].record,
    }),
    newer,
  );
  assert.equal(
    distributionLoadTransition(newer, { type: "failed", request: 1, message: "Old failure" }),
    newer,
  );
});

await test("uploads reuse interrupted attempts, restart terminal failures, and reject stale completions", () => {
  const uploading = uploadAttemptTransition(idle, {
    type: "select",
    source: "file-a",
    key: "one",
    fileName: "a.mp3",
  });

  assert.equal(
    uploadAttemptTransition(uploading, {
      type: "select",
      source: "file-b",
      key: "two",
      fileName: "b.mp3",
    }),
    uploading,
  );
  const interrupted = uploadAttemptTransition(uploading, { type: "interrupted", key: "one" });

  const retry = uploadAttemptTransition(interrupted, {
    type: "select",
    source: "file-a",
    key: "ignored",
    fileName: "a.mp3",
  });

  assert.equal(retry.key, "one");
  const terminal = uploadAttemptTransition(retry, { type: "conflicted", key: "one" });

  const restarted = uploadAttemptTransition(terminal, {
    type: "select",
    source: "file-a",
    key: "two",
    fileName: "a.mp3",
  });

  assert.equal(restarted.key, "two");
  assert.equal(uploadAttemptTransition(restarted, { type: "completed", key: "one" }), restarted);
  assert.deepEqual(uploadAttemptTransition(restarted, { type: "completed", key: "two" }), idle);

  const different = uploadAttemptTransition(interrupted, {
    type: "select",
    source: "file-b",
    key: "three",
    fileName: "b.mp3",
  });

  assert.equal(different.key, "three");

  const halfway = {
    completedParts: 1,
    totalParts: 2,
    uploadedBytes: 8,
    totalBytes: 16,
    partNumber: 1,
  };

  const progressed = uploadAttemptTransition(uploading, {
    type: "progress",
    key: "one",
    progress: halfway,
  });

  assert.equal(progressed.fileName, "a.mp3");
  assert.equal(progressed.progress, halfway);
  assert.equal(
    uploadAttemptTransition(progressed, { type: "progress", key: "stale", progress: halfway }),
    progressed,
  );
  assert.deepEqual(uploadAttemptTransition(progressed, { type: "interrupted", key: "one" }), {
    kind: "retryable",
    source: "file-a",
    key: "one",
  });
});

await test("inline host preserves early context and makes connection failure terminal", () => {
  const context = Schema.decodeUnknownSync(TaskViewContext)({
    slug: "machine-show",
    view: "show-setup",
  });

  const ready = hostTransition({ kind: "connecting" }, { type: "context-received", context });
  assert.equal(hostTransition(ready, { type: "connected" }), ready);
  const invalid = hostTransition(ready, { type: "invalid-context" });
  assert.equal(hostTransition(invalid, { type: "context-received", context }).kind, "ready");
  const failed = hostTransition(ready, { type: "connection-failed" });
  assert.equal(hostTransition(failed, { type: "context-received", context }), failed);
});
