import { Deferred, Effect, Fiber, Schema } from "effect";
import { exports } from "cloudflare:workers";
import { reset } from "cloudflare:test";
import { afterEach, expect, it } from "vitest";
import { body, readBytes, RequestBodyError } from "../src/http";

afterEach(reset);

const failure = Schema.Struct({
  error: Schema.Struct({
    code: Schema.Literal("Validation"),
    message: Schema.String,
    retryable: Schema.Literal(false),
  }),
});

it.each([
  { status: 400, type: "application/json", body: "{", message: "Invalid JSON." },
  { status: 415, type: "text/plain", body: "{}", message: "Send application/json." },
  {
    status: 413,
    type: "application/json",
    body: JSON.stringify({ text: "x".repeat(128 * 1024) }),
    message: "Request is too large.",
  },
])(
  "returns a non-retryable $status for an invalid operation request",
  async ({ status, type, body, message }) => {
    const response = await exports.default.fetch("http://localhost:8787/api/v1/list_podcasts", {
      method: "POST",
      headers: { Origin: "http://localhost:8787", "Content-Type": type },
      body,
    });

    expect(response.status).toBe(status);
    expect(Schema.decodeUnknownSync(failure)(await response.json()).error.message).toBe(message);
  },
);

it("bounds streamed bytes, cancels over-limit input and releases its reader", async () => {
  let cancelled = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2]));
      controller.enqueue(new Uint8Array([3, 4]));
    },
    cancel() {
      cancelled = true;
    },
  });

  await expect(Effect.runPromise(readBytes(stream, 3))).rejects.toThrow(RangeError);
  expect(cancelled).toBe(true);
  expect(stream.locked).toBe(false);

  const exact = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1]));
      controller.enqueue(new Uint8Array([2, 3]));
      controller.close();
    },
  });

  expect(await Effect.runPromise(readBytes(exact, 3))).toEqual(new Uint8Array([1, 2, 3]));
  expect(exact.locked).toBe(false);
});

it("keeps the size-limit response when stream cancellation itself fails", async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(4));
    },
    cancel() {
      throw new Error("Cleanup failed");
    },
  });

  const request = new Request("http://localhost/input", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: stream,
  });

  await expect(Effect.runPromise(body(request, 3))).rejects.toBeInstanceOf(RequestBodyError);
  expect(stream.locked).toBe(false);
});

it("cancels an interrupted body read and releases its reader", async () => {
  const started = Deferred.makeUnsafe<void>();
  let cancelled = false;

  const stream = new ReadableStream<Uint8Array>({
    pull() {
      Deferred.doneUnsafe(started, Effect.void);
    },
    cancel() {
      cancelled = true;
    },
  });

  const fiber = Effect.runFork(readBytes(stream, 8));
  await Effect.runPromise(Deferred.await(started));
  await Effect.runPromise(Fiber.interrupt(fiber));
  expect(cancelled).toBe(true);
  expect(stream.locked).toBe(false);
});
