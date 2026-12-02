import { Effect, Schema } from "effect";

export const readJsonResponse = Effect.fn(function* (response, limit) {
  if (!response.body) {
    return yield* Effect.fail(new Error("Missing JSON response body."));
  }

  const reader = yield* Effect.acquireRelease(
    Effect.try(() => response.body.getReader()),
    (reader) =>
      Effect.tryPromise(() => reader.cancel()).pipe(
        Effect.ignore,
        Effect.andThen(Effect.sync(() => reader.releaseLock())),
      ),
  );

  const chunks = [];
  let size = 0;

  while (true) {
    const { value, done } = yield* Effect.tryPromise(() => reader.read());

    if (done) {
      break;
    }

    size += value.byteLength;

    if (size > limit) {
      return yield* Effect.fail(new Error("Oversized API response"));
    }

    chunks.push(value);
  }

  return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json))(
    Buffer.concat(chunks).toString("utf8"),
  );
}, Effect.scoped);
