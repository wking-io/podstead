import { afterEach, expect, it, vi } from "vitest";
import { env, exports } from "cloudflare:workers";
import { Effect, Schema } from "effect";
import { reset, evictDurableObject, runInDurableObject } from "cloudflare:test";
import {
  beginTransfer,
  finishTransfer,
  transferState,
  TransferRecord,
} from "../src/transfer-state";
import type { Transfer, TransferOperation } from "../src/transfer-state";
import { emptyDistribution } from "../src/distribution";
import { distributionState, transitionDistribution } from "../src/distribution-state";
import { normalizeMediaType } from "@podstead/contracts";
import type { Actor } from "@podstead/contracts";
import { uploads } from "../src/uploads";

afterEach(reset);

function transfer(): Transfer {
  return {
    key: "uploads/state-show/test.mp3",
    uploadId: "multipart",
    partBytes: 10,
    receipt: "receipt",
    fingerprint: "fingerprint",
    principal: "owner",
    actorKind: "owner",
    slug: "state-show",
    type: "audio/mpeg",
    bytes: 20,
    parts: [],
    state: "uploading",
    accessToken: "test-only-upload-access",
    expiresAt: 1000,
  };
}

function claim(value: Transfer, operation: TransferOperation, now = 0) {
  const result = beginTransfer(value, operation, now);
  expect(result.kind).toBe("claimed");

  if (result.kind !== "claimed") {
    throw new Error("Expected an upload operation");
  }

  return result;
}

it("blocks completion and abortion while a part is being written", () => {
  const writing = claim(transfer(), { kind: "part", partNumber: 1 });

  for (const operation of [{ kind: "complete" }, { kind: "abort" }] as const) {
    expect(() => beginTransfer(writing.transfer, operation, 1)).toThrow("already in progress");
  }

  expect(() => finishTransfer(writing.transfer, writing.id, { kind: "completed" })).toThrow(
    "cannot accept",
  );
  expect(() =>
    finishTransfer(writing.transfer, writing.id, {
      kind: "part_received",
      part: { partNumber: 2, etag: "other" },
    }),
  ).toThrow("does not belong");

  const ready = finishTransfer(writing.transfer, writing.id, {
    kind: "part_received",
    part: { partNumber: 1, etag: "saved" },
  });

  expect(transferState(ready).kind).toBe("uploading");
  expect(ready.parts).toEqual([{ partNumber: 1, etag: "saved" }]);
});

it("rejects late receipts after an expired lease is replaced", () => {
  const old = claim(transfer(), { kind: "part", partNumber: 1 });
  const current = claim(old.transfer, { kind: "part", partNumber: 1 }, 120_000);
  expect(() =>
    finishTransfer(current.transfer, old.id, {
      kind: "part_received",
      part: { partNumber: 1, etag: "stale" },
    }),
  ).toThrow("superseded");
  expect(finishTransfer(current.transfer, old.id, { kind: "failed" })).toEqual(current.transfer);
});

it("returns malformed completion to upload but keeps uncertain sealing on its own recovery path", () => {
  const validation = claim(transfer(), { kind: "complete" });
  const retry = finishTransfer(validation.transfer, validation.id, { kind: "failed" });
  expect(transferState(retry).kind).toBe("uploading");
  const completion = claim(retry, { kind: "complete" });
  const sealing = finishTransfer(completion.transfer, completion.id, { kind: "validated" });
  const uncertain = finishTransfer(sealing, completion.id, { kind: "failed" });
  expect(transferState(uncertain).kind).toBe("completing");
  expect(() => beginTransfer(uncertain, { kind: "part", partNumber: 1 }, 1)).toThrow("unfinished");
  const resumed = claim(uncertain, { kind: "complete" }, 1);
  expect(transferState(resumed.transfer).kind).toBe("completing");
  expect(finishTransfer(resumed.transfer, resumed.id, { kind: "completed" }).state).toBe(
    "completed",
  );
});

it("never reopens completed or aborted uploads", () => {
  for (const state of ["completed", "aborted"] as const) {
    const terminal = { ...transfer(), state };
    expect(() => beginTransfer(terminal, { kind: "part", partNumber: 1 }, 1)).toThrow();
    expect(() =>
      finishTransfer(terminal, "old", {
        kind: "part_received",
        part: { partNumber: 1, etag: "late" },
      }),
    ).toThrow("superseded");
    expect(
      beginTransfer(terminal, state === "completed" ? { kind: "complete" } : { kind: "abort" }, 1)
        .kind,
    ).toBe("replayed");
  }
});

it("keeps an active upload operation across Durable Object eviction", async () => {
  const stub = env.PODCASTS.getByName("state-show");
  await stub.initialize("state-show", "State show");
  const actor: Actor = { id: "owner", kind: "owner", source: "test", grants: [] };

  const session = await stub.prepareTransfer(
    { slug: "state-show", type: "audio/mpeg", bytes: 8, idempotencyKey: crypto.randomUUID() },
    actor,
  );

  const active = await stub.beginTransfer(session.key, session.uploadId, actor, {
    kind: "part",
    partNumber: 1,
  });

  expect(active.kind).toBe("claimed");

  if (active.kind !== "claimed") {
    throw new Error("Expected an active transfer");
  }

  await evictDurableObject(stub);
  const url = new URL("http://localhost:8787/api/transfers/state-show");
  url.searchParams.set("key", session.key);
  url.searchParams.set("uploadId", session.uploadId);

  const denied = await exports.default.fetch(url.href, {
    method: "DELETE",
    headers: { Origin: url.origin },
  });

  expect(denied.status).toBe(409);
  expect(
    Schema.decodeUnknownSync(
      Schema.Struct({ error: Schema.Struct({ retryable: Schema.Boolean }) }),
    )(await denied.json()).error.retryable,
  ).toBe(true);
  await stub.finishTransfer(session.key, session.uploadId, actor, active.id, { kind: "failed" });
  expect(
    (await stub.beginTransfer(session.key, session.uploadId, actor, { kind: "abort" })).kind,
  ).toBe("claimed");
});

it("lets an owner save supersede a provider request without a late response overwriting it", () => {
  const requested = transitionDistribution(
    emptyDistribution("podcast_index"),
    {
      kind: "request",
      revision: 0,
      feedUrl: "https://media.example.com/feed.xml",
      action: "submit",
    },
    0,
  );

  const saved = transitionDistribution(
    requested,
    {
      kind: "save",
      revision: 1,
      feedUrl: requested.feedUrl,
      input: {
        status: "listed",
        listingUrl: "https://podcastindex.org/podcast/1",
        notes: "Owner checked",
      },
    },
    1,
  );

  const late = transitionDistribution(
    saved,
    { kind: "failed", revision: 1, action: "submit", message: "Late failure" },
    2,
  );

  expect(late).toEqual(saved);
  expect(distributionState(late, 2).kind).toBe("idle");
});

it("distinguishes active directory requests from expired requests that can be retried", () => {
  const first = transitionDistribution(
    emptyDistribution("podcast_index"),
    {
      kind: "request",
      revision: 0,
      feedUrl: "https://media.example.com/feed.xml",
      action: "check",
    },
    0,
  );

  expect(distributionState(first, 1).kind).toBe("requesting");
  expect(() =>
    transitionDistribution(
      first,
      { kind: "request", revision: 1, feedUrl: first.feedUrl, action: "check" },
      1,
    ),
  ).toThrow("already in progress");
  expect(distributionState(first, 30_000).kind).toBe("retryable");
  expect(
    transitionDistribution(
      first,
      { kind: "request", revision: 1, feedUrl: first.feedUrl, action: "check" },
      30_000,
    ).revision,
  ).toBe(2);
});

it("rejects a persisted terminal upload with an active operation", () => {
  expect(() =>
    Schema.decodeUnknownSync(TransferRecord)({
      ...transfer(),
      state: "completed",
      activity: { kind: "abort", id: "old", until: 1000 },
    }),
  ).toThrow();
});

it("normalizes m4a MIME aliases and skips failed finishTransfer on successful upload parts", async () => {
  expect(normalizeMediaType("audio/x-m4a")).toBe("audio/mp4");
  expect(normalizeMediaType("audio/m4a")).toBe("audio/mp4");
  expect(normalizeMediaType("audio/x-mpeg")).toBe("audio/mpeg");
  expect(normalizeMediaType("audio/mp3; charset=utf-8")).toBe("audio/mpeg");
  expect(normalizeMediaType("image/jpg")).toBe("image/jpeg");
  expect(normalizeMediaType("", "episode.m4a")).toBe("audio/mp4");
  expect(normalizeMediaType(undefined, "episode.m4a")).toBe("audio/mp4");
  expect(normalizeMediaType("application/octet-stream", "cover.JPG")).toBe("image/jpeg");
  expect(normalizeMediaType("video/mp4", "clip.mp4")).toBeNull();
  expect(normalizeMediaType("video/mp4", "clip.m4a")).toBeNull();
  expect(normalizeMediaType("", "clip.mp4")).toBeNull();

  const origin = "http://localhost:8787";
  const slug = "m4a-upload";

  await exports.default.fetch(`${origin}/api/v1/create_podcast`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ slug, title: "M4A show", idempotencyKey: crypto.randomUUID() }),
  });

  const prepared = await exports.default.fetch(`${origin}/api/v1/prepare_upload`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      slug,
      type: "audio/x-m4a",
      bytes: 12,
      idempotencyKey: crypto.randomUUID(),
    }),
  });

  expect(prepared.status).toBe(200);

  const session = Schema.decodeUnknownSync(
    Schema.Struct({
      value: Schema.Struct({
        key: Schema.String,
        type: Schema.String,
        partUrl: Schema.String,
        completeUrl: Schema.String,
      }),
    }),
  )(await prepared.json()).value;

  expect(session.type).toBe("audio/mp4");
  expect(session.key.endsWith(".m4a")).toBe(true);

  const stub = env.PODCASTS.getByName(slug);
  const events: Array<string> = [];

  await runInDurableObject(stub, (instance) => {
    const transfers = instance["transfers"];
    const original = transfers.finish.bind(transfers);

    vi.spyOn(transfers, "finish").mockImplementation((key, uploadId, actor, id, event) => {
      events.push(event.kind);

      return original(key, uploadId, actor, id, event);
    });
  });

  const m4aBytes = new Uint8Array([0, 0, 0, 12, 102, 116, 121, 112, 77, 52, 65, 32]);

  const part = await exports.default.fetch(`${session.partUrl}&part=1`, {
    method: "PUT",
    headers: { "Content-Length": String(m4aBytes.byteLength) },
    body: m4aBytes,
  });

  expect(part.status).toBe(200);

  const completed = await exports.default.fetch(session.completeUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify([await part.json()]),
  });

  expect(completed.status).toBe(200);
  expect(events).toEqual(["part_received", "validated", "completed"]);
  vi.restoreAllMocks();
});

it("times out a part upload that R2 stops accepting with a retryable error", async () => {
  const key = `uploads/stalled-show/${crypto.randomUUID()}.mp3`;
  const upload = await env.PRIVATE.createMultipartUpload(key);
  vi.spyOn(upload, "uploadPart").mockReturnValue(new Promise(() => {}));
  const resume = vi.spyOn(env.PRIVATE, "resumeMultipartUpload").mockReturnValue(upload);
  const url = new URL("http://localhost:8787/api/transfers/stalled-show/part");
  url.search = new URLSearchParams({ key, uploadId: upload.uploadId, part: "1" }).toString();

  try {
    const error = await Effect.runPromise(
      Effect.flip(
        uploads(
          new Request(url, {
            method: "PUT",
            headers: { "Content-Length": "5" },
            body: new Uint8Array(5),
          }),
          env,
          "stalled-show",
          "part",
          url,
          {
            bytes: 5,
            partBytes: 5,
            onInvalidCompletion: () => Effect.void,
            onCompletionReady: () => Effect.void,
          },
          { lookupMs: 100, writeMs: 100, chunkMs: 100, commitMs: 100 },
        ),
      ),
    );

    expect(error).toMatchObject({ code: "Storage", retryable: true });
    expect(error.message).toMatch(
      new RegExp(`^(Writing|Saving) upload part 1 of ${key} did not respond within 100 ms\\.$`),
    );
  } finally {
    resume.mockRestore();
  }
});
