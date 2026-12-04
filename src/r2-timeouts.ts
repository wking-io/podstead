import { Effect, Schema } from "effect";
import { DomainError, fail } from "@podstead/contracts";

export type R2Limits = {
  readonly lookupMs: number;
  readonly writeMs: number;
  readonly chunkMs: number;
  readonly commitMs: number;
};

export const r2Limits: R2Limits = {
  lookupMs: 10_000,
  writeMs: 30_000,
  chunkMs: 30_000,
  commitMs: 60_000,
};

export type CopySteps = { readonly read: string; readonly write: string };

export function durationText(ms: number) {
  return ms % 1000 === 0 ? `${ms / 1000} seconds` : `${ms} ms`;
}

export function r2TimedOut(task: string, ms: number) {
  return fail("Storage", `${task} did not respond within ${durationText(ms)}.`);
}

export function timedR2<A>(task: string, limitMs: number, call: () => Promise<A>) {
  return Effect.tryPromise({
    try: call,
    catch: (cause) => (cause instanceof DomainError ? cause : fail("Storage", `${task} failed.`)),
  }).pipe(
    Effect.timeoutOrElse({
      duration: limitMs,
      orElse: () => Effect.fail(r2TimedOut(task, limitMs)),
    }),
  );
}

export function copyChunks(
  reader: ReadableStreamDefaultReader<unknown>,
  writer: WritableStreamDefaultWriter<Uint8Array>,
  steps: CopySteps,
  chunkMs: number,
) {
  return Effect.gen(function* () {
    let chunk = yield* timedR2(steps.read, chunkMs, () => reader.read());

    while (!chunk.done) {
      const bytes = yield* Schema.decodeUnknownEffect(Schema.Uint8Array)(chunk.value).pipe(
        Effect.mapError(() => fail("Storage", `${steps.read} returned invalid data.`)),
      );

      yield* timedR2(steps.write, chunkMs, () => writer.write(bytes));
      chunk = yield* timedR2(steps.read, chunkMs, () => reader.read());
    }

    yield* timedR2(steps.write, chunkMs, () => writer.close());
  });
}

export function progressLimitedBody(body: ReadableStream<unknown>, task: string, chunkMs: number) {
  const reader = body.getReader();

  const cancelSource = () =>
    timedR2(`Closing ${task}`, chunkMs, () => reader.cancel()).pipe(Effect.ignore);

  const nextChunk = timedR2(task, chunkMs, () => reader.read()).pipe(
    Effect.flatMap((chunk) =>
      chunk.done
        ? Effect.succeed(null)
        : Schema.decodeUnknownEffect(Schema.Uint8Array)(chunk.value).pipe(
            Effect.mapError(() => fail("Storage", `${task} returned invalid data.`)),
          ),
    ),
    Effect.tapError(cancelSource),
  );

  return new ReadableStream<Uint8Array>({
    pull: (controller) =>
      Effect.runPromise(
        nextChunk.pipe(
          Effect.map((bytes) => (bytes ? controller.enqueue(bytes) : controller.close())),
        ),
      ),
    cancel: () => Effect.runPromise(cancelSource()),
  });
}
