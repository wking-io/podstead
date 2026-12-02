import { Effect } from "effect";
import { DomainError } from "@podstead/contracts";
import { integrationError } from "./errors";

function rpcError(cause: Error) {
  return cause instanceof DomainError
    ? new Error(
        `Podstead/${cause.code}/${cause.retryable ? "retryable" : "terminal"}:${cause.message}`,
      )
    : cause;
}

export function rpc<T>(call: () => PromiseLike<T> | T): Effect.Effect<T, Error> {
  return Effect.tryPromise({ try: () => Promise.resolve(call()), catch: integrationError });
}

export function rpcSync<T>(fn: () => T): T {
  return Effect.runSync(
    Effect.try({ try: fn, catch: integrationError }).pipe(Effect.mapError(rpcError)),
  );
}

export function rpcAsync<T>(task: Effect.Effect<T, Error>): Promise<T> {
  return Effect.runPromise(task.pipe(Effect.mapError(rpcError)));
}
