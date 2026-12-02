import { NodeServices } from "@effect/platform-node";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, mkdir, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { createClient } from "../packages/sdk/dist/index.js";
import { checkedFile } from "../packages/cli/src/files.ts";

await test("SDK validates envelopes and preserves typed policy failures", async () => {
  const error = { code: "Forbidden", message: "Permission required", retryable: false };

  const denied = createClient({
    url: "http://localhost:8787",
    fetch: async () => Response.json({ error }, { status: 403 }),
  });

  await assert.rejects(
    Effect.runPromise(denied.call("list_podcasts", {})),
    (e) => e.code === "Forbidden" && e.retryable === false,
  );

  const malformed = createClient({
    url: "http://localhost:8787",
    fetch: async () => Response.json({ value: { items: [{ slug: "bad value" }], next: null } }),
  });

  await assert.rejects(
    Effect.runPromise(malformed.call("list_podcasts", {})),
    (e) => e.code === "Transport",
  );
  let called = false;

  const invalid = createClient({
    url: "http://localhost:8787",
    fetch: async () => {
      called = true;
      throw new Error();
    },
  });

  await assert.rejects(
    Effect.runPromise(
      invalid.call("create_podcast", { slug: "../bad", title: "x", idempotencyKey: "a" }),
    ),
    (e) => e.code === "Validation",
  );
  assert.equal(called, false);
});

await test("SDK accepts production R2 multipart IDs in preparation and recovery", async () => {
  const transfer = {
    key: "uploads/test-show/audio.mp3",
    uploadId: "opaque-r2-" + "a".repeat(333),
    partBytes: 10 * 1024 ** 2,
    bytes: 12,
    type: "audio/mpeg",
    state: "uploading",
    parts: [],
    partUrl: "https://studio.example.com/api/transfers/test-show/part",
    completeUrl: "https://studio.example.com/api/transfers/test-show/complete",
    abortUrl: "https://studio.example.com/api/transfers/test-show",
  };

  const client = createClient({
    url: "https://studio.example.com",
    fetch: async (url, options) => {
      if (url.endsWith("/get_upload")) {
        assert.equal(JSON.parse(options.body).uploadId, transfer.uploadId);
      }

      return Response.json({ value: transfer });
    },
  });

  assert.deepEqual(
    await Effect.runPromise(
      client.call("prepare_upload", {
        slug: "test-show",
        type: transfer.type,
        bytes: transfer.bytes,
        idempotencyKey: "upload",
      }),
    ),
    transfer,
  );
  assert.deepEqual(
    await Effect.runPromise(
      client.call("get_upload", {
        slug: "test-show",
        key: transfer.key,
        uploadId: transfer.uploadId,
      }),
    ),
    transfer,
  );
});

await test("upload boundary rejects traversal, directories and escaping symlinks", async () => {
  const dir = await mkdtemp(join(tmpdir(), "podstead-boundary-"));
  const root = join(dir, "allowed");
  await mkdir(root);
  await writeFile(join(dir, "outside.mp3"), "private");
  await writeFile(join(root, "episode.mp3"), "ID3");
  await symlink(join(dir, "outside.mp3"), join(root, "escape.mp3"));

  try {
    for (const path of ["../outside.mp3", "escape.mp3", ".", process.execPath]) {
      await assert.rejects(
        Effect.runPromise(
          checkedFile(root, path).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
        ),
      );
    }

    const file = await Effect.runPromise(
      checkedFile(root, "episode.mp3").pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    );

    assert.equal(file.size, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
