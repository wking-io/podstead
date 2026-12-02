import { Effect } from "effect";
import { test } from "node:test";
import assert from "node:assert/strict";
import { tsImport } from "tsx/esm/api";

const { uploads } = await tsImport("../src/uploads.ts", import.meta.url);

await test("multipart completion validates persisted metadata omitted from the completion response", async () => {
  const key = "uploads/test-show/00000000-0000-0000-0000-000000000001.jpg";

  const stored = {
    size: 202_501,
    customMetadata: { bytes: "202501" },
    httpMetadata: { contentType: "image/jpeg" },
  };

  let completed = false;

  const env = {
    PRIVATE: {
      head: async () => (completed ? stored : null),
      resumeMultipartUpload: () => ({
        complete: async () => {
          completed = true;

          return { size: 202_501 };
        },
      }),
      delete: async () => assert.fail("A valid completed upload must not be deleted"),
    },
  };

  const url = new URL("https://studio.example.com/api/transfers/test-show/complete");
  url.searchParams.set("key", key);
  url.searchParams.set("uploadId", "opaque-r2-" + "a".repeat(333));

  const request = new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify([{ partNumber: 1, etag: "part" }]),
  });

  const response = await Effect.runPromise(
    uploads(request, env, "test-show", "complete", url, {
      bytes: stored.size,
      partBytes: 10 * 1024 * 1024,
      onCompletionReady: () => Effect.void,
      onInvalidCompletion: () =>
        Effect.sync(() => assert.fail("A valid upload must not be invalidated")),
    }),
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { key, bytes: 202_501, type: "image/jpeg" });
});
