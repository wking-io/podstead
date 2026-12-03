import { Effect } from "effect";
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
