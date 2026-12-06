import { test } from "node:test";
import assert from "node:assert/strict";
import { tsImport } from "tsx/esm/api";

const { taskActionTransition, taskActionFeedback } = await tsImport(
  "../packages/ui/src/task-action-state.ts",
  import.meta.url,
);

const { uploadAttemptTransition } = await tsImport(
  "../packages/ui/src/upload-attempt.ts",
  import.meta.url,
);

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
