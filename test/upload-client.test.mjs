import { test } from "node:test";
import assert from "node:assert/strict";
import { Effect } from "effect";
import { tsImport } from "tsx/esm/api";

const { createClient, resolveMediaType, toOperationClient } = await tsImport(
  "../packages/sdk/src/index.ts",
  import.meta.url,
);

const source = new Blob(["ID3abc"]);

const origin = "https://studio.example.com";

const asset = { key: "uploads/test-show/audio.mp3", bytes: source.size, type: "audio/mpeg" };

function session() {
  return {
    ...asset,
    uploadId: "opaque-r2-upload",
    partBytes: 3,
    state: "uploading",
    parts: [],
    partUrl: `${origin}/api/transfers/test-show/part?token=scoped`,
    completeUrl: `${origin}/api/transfers/test-show/complete?token=scoped`,
    abortUrl: `${origin}/api/transfers/test-show?token=scoped`,
  };
}

function clientFor(transfer, binary) {
  const client = createClient({
    url: origin,
    headers: { Authorization: "Bearer owner" },
    fetch: async (url, options) => {
      if (url.endsWith("/prepare_upload")) {
        return Response.json({ value: transfer });
      }

      return binary(url, options);
    },
  });

  return client.upload("test-show", source, asset.type, "same-upload-key");
}

const unexpected = async () => assert.fail("Terminal uploads must not transfer bytes again");

await test("HTTP upload resumes received parts and completes with ordered receipts", async () => {
  const transfer = session();
  transfer.parts = [{ partNumber: 1, etag: "first" }];
  const requests = [];

  const program = clientFor(transfer, async (url, options) => {
    requests.push({ url, options });
    assert.equal(options.redirect, "error");
    assert.equal(options.signal.aborted, false);

    if (options.method === "PUT") {
      assert.equal(new URL(url).searchParams.get("part"), "2");
      assert.equal(await options.body.text(), "abc");

      return Response.json({ partNumber: 2, etag: "second" });
    }

    assert.equal(options.method, "POST");
    assert.deepEqual(JSON.parse(options.body), [
      { partNumber: 1, etag: "first" },
      { partNumber: 2, etag: "second" },
    ]);

    return Response.json(asset);
  });

  assert.deepEqual(await Effect.runPromise(program), asset);
  assert.equal(requests.length, 2);
});

await test("HTTP upload replays completed and rejects aborted sessions without binary requests", async () => {
  const completed = { ...session(), state: "completed" };
  const aborted = { ...session(), state: "aborted" };
  assert.deepEqual(await Effect.runPromise(clientFor(completed, unexpected)), asset);
  await assert.rejects(
    Effect.runPromise(clientFor(aborted, unexpected)),
    (error) => error.code === "Conflict" && error.message.includes("new idempotency key"),
  );
});

await test("HTTP upload rejects malformed and mismatched part receipts before completion", async () => {
  for (const receipt of [
    { partNumber: 2, etag: "wrong-part" },
    { partNumber: 1, etag: "" },
    { etag: "missing" },
  ]) {
    let requests = 0;

    const program = clientFor(session(), async (_url, options) => {
      requests++;
      assert.equal(options.method, "PUT");

      return Response.json(receipt);
    });

    await assert.rejects(Effect.runPromise(program), (error) => error.code === "Transport");
    assert.equal(requests, 1);
  }
});

await test("HTTP upload rejects inconsistent saved part receipts before sending bytes", async () => {
  for (const parts of [
    [{ partNumber: 3, etag: "outside-upload" }],
    [
      { partNumber: 1, etag: "first" },
      { partNumber: 1, etag: "duplicate" },
    ],
    [{ partNumber: 1, etag: "" }],
  ]) {
    const program = clientFor({ ...session(), parts }, async () =>
      assert.fail("Invalid saved receipts must stop recovery"),
    );

    await assert.rejects(Effect.runPromise(program), (error) => error.code === "Transport");
  }
});

await test("HTTP upload rejects malformed completion receipts and mismatched asset identity", async () => {
  for (const receipt of [
    { ...asset, key: "another-asset" },
    { ...asset, bytes: 99 },
    { ...asset, type: "image/png" },
    { ...asset, bytes: -1 },
  ]) {
    const transfer = {
      ...session(),
      parts: [
        { partNumber: 1, etag: "first" },
        { partNumber: 2, etag: "second" },
      ],
    };

    const program = clientFor(transfer, async (_url, options) => {
      assert.equal(options.method, "POST");

      return Response.json(receipt);
    });

    await assert.rejects(Effect.runPromise(program), (error) => error.code === "Transport");
  }
});

await test("HTTP upload rejects a prepared session for different source metadata", async () => {
  const program = clientFor({ ...session(), bytes: 99 }, async () =>
    assert.fail("Source mismatch must stop the upload"),
  );

  await assert.rejects(Effect.runPromise(program), (error) => error.code === "Transport");
});

await test("HTTP upload refuses credential-bearing binary requests to a different origin", async () => {
  const transfer = { ...session(), partUrl: "https://untrusted.example/part?token=scoped" };

  const program = clientFor(transfer, async () =>
    assert.fail("Credentials must stay on the configured origin"),
  );

  await assert.rejects(Effect.runPromise(program), (error) => error.code === "Transport");
});

await test("SDK upload reports progress, retries retryable part failures, and supports AbortSignal cancellation", async () => {
  const events = [];
  let part1Attempts = 0;

  const client = createClient({
    url: origin,
    headers: async () => ({ Authorization: "Bearer refreshed-token" }),
    fetch: async (url, options) => {
      assert.equal(new Headers(options.headers).get("Authorization"), "Bearer refreshed-token");

      if (url.endsWith("/prepare_upload")) {
        return Response.json({ value: session() });
      }

      if (options.method === "PUT") {
        const partNumber = Number(new URL(url).searchParams.get("part"));

        if (partNumber === 1 && part1Attempts === 0) {
          part1Attempts++;
          throw new Error("transient network blip");
        }

        return Response.json({ partNumber, etag: `etag-${partNumber}` });
      }

      return Response.json(asset);
    },
  });

  const uploaded = await Effect.runPromise(
    client.upload("test-show", source, asset.type, "retry-key", {
      maxPartAttempts: 2,
      retryDelayMs: 0,
      onProgress: (event) => events.push(event),
    }),
  );

  assert.deepEqual(uploaded, asset);
  assert.equal(part1Attempts, 1);
  assert.deepEqual(events, [
    { completedParts: 1, totalParts: 2, uploadedBytes: 3, totalBytes: 6, partNumber: 1 },
    { completedParts: 2, totalParts: 2, uploadedBytes: 6, totalBytes: 6, partNumber: 2 },
  ]);

  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    Effect.runPromise(
      client.upload("test-show", source, asset.type, "cancel-key", {
        signal: controller.signal,
      }),
    ),
    (error) => error.code === "Transport" && error.message.includes("cancelled"),
  );

  const resilient = await Effect.runPromise(
    client.upload("test-show", source, asset.type, "nan-and-throwing-progress", {
      maxPartAttempts: Number.NaN,
      retryDelayMs: Number.NaN,
      onProgress: () => {
        throw new Error("listener error");
      },
    }),
  );

  assert.deepEqual(resilient, asset);
});

await test("SDK resolves .m4a media types, provides toOperationClient, and fails invalid URLs in Effect", async () => {
  assert.equal(resolveMediaType({ name: "ep.m4a", type: "audio/x-m4a" }), "audio/mp4");
  assert.equal(resolveMediaType({ name: "ep.m4a", type: "" }), "audio/mp4");
  assert.equal(resolveMediaType({ name: "ep.mp3", type: "audio/mpeg" }), "audio/mpeg");
  assert.equal(resolveMediaType({ name: "cover.JPG", type: "" }), "image/jpeg");
  assert.equal(resolveMediaType({ name: "episode-01.srt", type: "" }), "application/x-subrip");
  assert.equal(resolveMediaType({ name: "notes.pdf", type: "application/pdf" }), undefined);

  const badClient = createClient({ url: "http://remote.example.com" });
  await assert.rejects(
    Effect.runPromise(badClient.call("list_podcasts", {})),
    (error) => error.code === "Validation",
  );

  const sdk = createClient({
    url: origin,
    fetch: async (url, options) => {
      if (url.endsWith("/list_podcasts")) {
        return Response.json({ value: { items: [], next: null } });
      }

      if (url.endsWith("/prepare_upload")) {
        return Response.json({ value: { ...session(), type: "audio/mp4" } });
      }

      if (options.method === "PUT") {
        const partNumber = Number(new URL(url).searchParams.get("part"));

        return Response.json({ partNumber, etag: `etag-${partNumber}` });
      }

      return Response.json({ ...asset, type: "audio/mp4" });
    },
  });

  const opClient = toOperationClient(sdk);
  assert.deepEqual(await opClient.call("list_podcasts", {}), { items: [], next: null });

  const m4aFile = new File(["ID3abc"], "episode.m4a", { type: "audio/x-m4a" });
  assert.deepEqual(await opClient.upload("test-show", m4aFile, "m4a-key"), {
    ...asset,
    type: "audio/mp4",
  });
});
