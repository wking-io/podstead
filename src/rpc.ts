import { DomainError } from "@r2cast/contracts";
function rethrow(error: unknown): never {
  if (error instanceof DomainError) throw new Error(`R2cast/${error.code}:${error.message}`);
  throw error;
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
