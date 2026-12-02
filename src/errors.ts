import { fail, remoteError } from "@podstead/contracts";

export const integrationError = (cause: unknown): Error =>
  remoteError(cause) ??
  (cause instanceof Error
    ? cause
    : fail("Storage", "The platform operation failed. Retry with the same idempotency key."));
