import { Schema } from "effect";
import { Asset, TransferSchema, DomainError, fail } from "@r2cast/contracts";

const lease = { id: Schema.String, until: Schema.Number };

const activity = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("part"), ...lease, partNumber: Schema.Number }),
  Schema.Struct({
    kind: Schema.Literal("complete"),
    stage: Schema.Literals(["validating", "sealing"]),
    ...lease,
  }),
  Schema.Struct({ kind: Schema.Literal("abort"), ...lease }),
]);

// The wire state stays compatible. Activity records the operation that must finish
// before another request can change this upload, including across object eviction.
export const TransferRecord = Schema.Struct({
  key: TransferSchema.fields.key,
  uploadId: TransferSchema.fields.uploadId,
  partBytes: TransferSchema.fields.partBytes,
  receipt: Schema.String,
  fingerprint: Schema.String,
  principal: Schema.String,
  actorKind: Schema.Literals(["owner", "agent"]),
  legacyEpoch: Schema.mutableKey(Schema.optionalKey(Schema.String)),
  slug: Schema.String,
  type: Asset.fields.type,
  bytes: Asset.fields.bytes,
  parts: TransferSchema.fields.parts,
  state: TransferSchema.fields.state,
  activity: Schema.optionalKey(activity),
  accessToken: Schema.String,
  expiresAt: Schema.mutableKey(Schema.Number),
}).check(Schema.makeFilter((value) => value.state === "uploading" || value.activity === undefined));

export type Transfer = typeof TransferRecord.Type;

export type TransferOperation =
  { kind: "part"; partNumber: number } | { kind: "complete" } | { kind: "abort" };

export type TransferEvent =
  | { kind: "part_received"; part: { partNumber: number; etag: string } }
  | { kind: "validated" }
  | { kind: "completed" }
  | { kind: "aborted" }
  | { kind: "invalidated" }
  | { kind: "failed" };

export type TransferState =
  | { kind: "uploading"; transfer: Transfer }
  | {
      kind: "writing";
      transfer: Transfer;
      activity: Extract<typeof activity.Type, { kind: "part" }>;
    }
  | {
      kind: "validating" | "completing";
      transfer: Transfer;
      activity: Extract<typeof activity.Type, { kind: "complete" }>;
    }
  | {
      kind: "aborting";
      transfer: Transfer;
      activity: Extract<typeof activity.Type, { kind: "abort" }>;
    }
  | { kind: "completed"; transfer: Transfer }
  | { kind: "aborted"; transfer: Transfer };

export function transferState(transfer: Transfer): TransferState {
  if (transfer.state !== "uploading") {
    if (transfer.activity) {
      throw fail("Storage", "A finished upload cannot have an active operation.");
    }

    return { kind: transfer.state, transfer };
  }

  const operation = transfer.activity;

  if (!operation) {
    return { kind: "uploading", transfer };
  }

  switch (operation.kind) {
    case "part":
      return { kind: "writing", transfer, activity: operation };
    case "complete":
      return {
        kind: operation.stage === "validating" ? "validating" : "completing",
        transfer,
        activity: operation,
      };
    case "abort":
      return { kind: "aborting", transfer, activity: operation };
  }
}

export function beginTransfer(transfer: Transfer, operation: TransferOperation, now: number) {
  const state = transferState(transfer);

  if (state.kind === "completed" && operation.kind === "complete") {
    return { kind: "replayed" as const, transfer };
  }

  if (state.kind === "aborted" && operation.kind === "abort") {
    return { kind: "replayed" as const, transfer };
  }

  requireAvailable(state, operation, now);

  if (
    operation.kind === "part" &&
    (!Number.isInteger(operation.partNumber) ||
      operation.partNumber < 1 ||
      operation.partNumber > Math.ceil(transfer.bytes / transfer.partBytes))
  ) {
    throw fail("Validation", "Upload part is outside the declared file.");
  }

  const id = crypto.randomUUID();

  return {
    kind: "claimed" as const,
    id,
    transfer: {
      ...transfer,
      activity:
        operation.kind === "complete"
          ? {
              ...operation,
              id,
              until: now + 120_000,
              stage: state.kind === "completing" ? ("sealing" as const) : ("validating" as const),
            }
          : { ...operation, id, until: now + 120_000 },
    },
  };
}

function requireAvailable(state: TransferState, operation: TransferOperation, now: number) {
  switch (state.kind) {
    case "completed":
      throw fail("Conflict", "Upload already completed.");
    case "aborted":
      throw fail("Conflict", "Upload was aborted.");
    case "completing":
    case "aborting":
      if (operation.kind !== state.activity.kind) {
        throw new DomainError({
          code: "Conflict",
          message: "Retry the unfinished upload operation before changing the file.",
          retryable: true,
        });
      }

      break;
    case "uploading":
    case "validating":
    case "writing":
      break;
  }

  if ("activity" in state && state.activity.until > now) {
    throw new DomainError({
      code: "Conflict",
      message: "An upload operation is already in progress. Retry in a moment.",
      retryable: true,
    });
  }
}

export function finishTransfer(transfer: Transfer, id: string, event: TransferEvent): Transfer {
  const state = transferState(transfer);

  if (event.kind === "failed") {
    if (!("activity" in state) || state.activity.id !== id) {
      return transfer;
    }

    return state.kind === "writing" || state.kind === "validating"
      ? settled(transfer, "uploading")
      : { ...transfer, activity: { ...state.activity, until: 0 } };
  }

  if (!("activity" in state) || state.activity.id !== id) {
    throw fail("Conflict", "This upload operation was superseded. Reload its current state.");
  }

  return applyTransferEvent(state, event);
}

function applyTransferEvent(
  state: TransferState,
  event: Exclude<TransferEvent, { kind: "failed" }>,
): Transfer {
  const { transfer } = state;

  switch (event.kind) {
    case "validated":
      if (state.kind === "validating" || state.kind === "completing") {
        return { ...transfer, activity: { ...state.activity, stage: "sealing" } };
      }

      break;
    case "part_received": {
      if (
        state.kind !== "writing" ||
        state.activity.partNumber !== event.part.partNumber ||
        !event.part.etag
      ) {
        throw fail("Conflict", "The part receipt does not belong to this upload operation.");
      }

      return {
        ...settled(transfer, "uploading"),
        parts: [
          ...transfer.parts.filter((p) => p.partNumber !== event.part.partNumber),
          event.part,
        ].sort((a, b) => a.partNumber - b.partNumber),
      };
    }

    case "completed":
      if (state.kind === "completing") {
        return settled(transfer, "completed");
      }

      break;
    case "aborted":
      if (state.kind === "aborting") {
        return settled(transfer, "aborted");
      }

      break;
    case "invalidated":
      if (state.kind === "completing") {
        return settled(transfer, "aborted");
      }

      break;
  }

  throw fail("Conflict", "The upload cannot accept this transition.");
}

function settled(transfer: Transfer, state: Transfer["state"]): Transfer {
  const { activity: _activity, ...rest } = transfer;

  return { ...rest, state };
}
