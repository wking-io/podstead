import { DomainError } from "@podstead/contracts";

function rethrow(cause: unknown): never {
  if (cause instanceof DomainError) {
    throw new Error(
      `Podstead/${cause.code}/${cause.retryable ? "retryable" : "terminal"}:${cause.message}`,
    );
  }

  throw cause;
}

export function rpcSync<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    return rethrow(error);
  }
}

export async function rpcAsync<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    return rethrow(error);
  }
}
