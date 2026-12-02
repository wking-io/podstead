import { Deferred, Effect, Fiber } from "effect";
import { env } from "cloudflare:workers";
import { reset, runInDurableObject } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import { startUpload, uploads } from "../src/uploads";

afterEach(reset);

it("cancels streamed upload input and waits for the storage operation on interruption", async () => {
  const session = await Effect.runPromise(
    startUpload(env, "resource-show", { type: "audio/mpeg", bytes: 100 }),
  );

  const read = Deferred.makeUnsafe<void>();
  let cancelled = false;

  const stream = new ReadableStream<Uint8Array>({
    pull() {
      Deferred.doneUnsafe(read, Effect.void);
    },
    cancel() {
      cancelled = true;
    },
  });

  const url = new URL("http://localhost/upload");
  url.search = new URLSearchParams({
    key: session.key,
    uploadId: session.uploadId,
    part: "1",
  }).toString();

  const request = new Request(url, {
    method: "PUT",
    headers: { "Content-Length": "100" },
    body: stream,
  });

  const fiber = Effect.runFork(
    uploads(request, env, "resource-show", "part", url, {
      bytes: 100,
      partBytes: session.partBytes,
      onCompletionReady: () => Effect.void,
      onInvalidCompletion: () => Effect.void,
    }),
  );

  try {
    await Effect.runPromise(Deferred.await(read));
    await Effect.runPromise(Fiber.interrupt(fiber));
    expect(cancelled).toBe(true);
    expect(stream.locked).toBe(false);
  } finally {
    await Effect.runPromise(Fiber.interrupt(fiber));
    await env.PRIVATE.resumeMultipartUpload(session.key, session.uploadId).abort();
  }
});

it("aborts a multipart upload when its durable receipt cannot be saved", async () => {
  const slug = "failed-receipt";
  const stub = env.PODCASTS.getByName(slug);
  await stub.initialize(slug);
  await runInDurableObject(stub, async (instance, state) => {
    const bucket = instance["env"].PRIVATE;
    const resume = bucket.resumeMultipartUpload.bind(bucket);
    let aborted = 0;

    const resumed = vi
      .spyOn(bucket, "resumeMultipartUpload")
      .mockImplementation((key, uploadId) => {
        const upload = resume(key, uploadId);
        const abort = upload.abort.bind(upload);
        vi.spyOn(upload, "abort").mockImplementation(async () => {
          await abort();
          aborted++;
        });

        return upload;
      });

    const exec = state.storage.sql.exec.bind(state.storage.sql);

    const fault = vi
      .spyOn(state.storage.sql, "exec")
      .mockImplementation((query: string, ...args: Array<SqlStorageValue>) => {
        if (query.startsWith("INSERT INTO upload_sessions")) {
          throw new Error("Receipt storage unavailable");
        }

        return exec(query, ...args);
      });

    try {
      await expect(
        instance.prepareTransfer(
          { slug, type: "audio/mpeg", bytes: 100, idempotencyKey: crypto.randomUUID() },
          {
            id: "owner",
            kind: "owner",
            source: "test",
            grants: [],
          },
        ),
      ).rejects.toThrow("Receipt storage unavailable");
      expect(aborted).toBe(1);
      expect(state.storage.sql.exec("SELECT key FROM upload_sessions").toArray()).toEqual([]);
    } finally {
      fault.mockRestore();
      resumed.mockRestore();
    }
  });
});
