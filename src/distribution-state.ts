import type { DistributionRecord } from "./distribution";

export type DistributionState =
  | { kind: "idle"; record: DistributionRecord }
  | { kind: "requesting"; record: DistributionRecord; until: number }
  | { kind: "retryable"; record: DistributionRecord };

type ProviderResult = Pick<DistributionRecord, "status" | "listingUrl"> | null;

type DistributionEvent =
  | {
      kind: "save";
      revision: number;
      feedUrl: string;
      input: Pick<DistributionRecord, "status" | "listingUrl" | "notes">;
    }
  | { kind: "request"; revision: number; feedUrl: string; action: "submit" | "check" }
  | { kind: "received"; revision: number; action: "submit" | "check"; result: ProviderResult }
  | { kind: "failed"; revision: number; action: "submit" | "check"; message: string };

export function distributionState(record: DistributionRecord, now: number): DistributionState {
  if (record.pendingUntil === null) {
    return { kind: "idle", record };
  }

  return record.pendingUntil > now
    ? { kind: "requesting", record, until: record.pendingUntil }
    : { kind: "retryable", record };
}

// Owner saves deliberately supersede pending requests. Provider responses may only
// finish their own revision; a late response never overwrites newer owner input.
export function transitionDistribution(
  record: DistributionRecord,
  event: DistributionEvent,
  now: number,
): DistributionRecord {
  const state = distributionState(record, now);
  const updatedAt = new Date(now).toISOString();

  switch (event.kind) {
    case "save":
      requireRevision(record, event.revision);

      return {
        ...record,
        ...event.input,
        source: "owner",
        feedUrl: event.feedUrl,
        revision: record.revision + 1,
        updatedAt,
        checkedAt: null,
        lastError: null,
        pendingUntil: null,
      };
    case "request":
      requireRevision(record, event.revision);
      requireRequest(state, event.feedUrl);

      if (
        event.action === "submit" &&
        (record.status === "submitted" || record.status === "listed")
      ) {
        return record;
      }

      return {
        ...record,
        feedUrl: event.feedUrl,
        revision: record.revision + 1,
        pendingUntil: now + 30_000,
        updatedAt,
      };
    case "received":
    case "failed":
      if (record.revision !== event.revision) {
        return record;
      }

      if (state.kind === "idle") {
        throw new Error("409:There is no directory request to complete.");
      }

      return finishRequest(record, event, updatedAt);
  }
}

function requireRevision(record: DistributionRecord, revision: number) {
  if (record.revision !== revision) {
    throw new Error("409:Distribution changed in another tab. Refresh before trying again.");
  }
}

function requireRequest(state: DistributionState, feedUrl: string) {
  if (state.kind === "requesting") {
    throw new Error("409:A directory request is already in progress. Refresh in a moment.");
  }

  if (state.record.feedUrl && state.record.feedUrl !== feedUrl) {
    throw new Error(
      "409:The RSS address changed. Update the existing directory listing, then save its status before continuing.",
    );
  }
}

function finishRequest(
  record: DistributionRecord,
  event: Extract<DistributionEvent, { kind: "received" | "failed" }>,
  updatedAt: string,
): DistributionRecord {
  const next = { ...record, revision: record.revision + 1, pendingUntil: null, updatedAt };

  if (event.kind === "failed") {
    return {
      ...next,
      status: event.action === "submit" ? "needs_attention" : record.status,
      lastError: event.message,
    };
  }

  return {
    ...next,
    ...event.result,
    source: event.result ? "api" : record.source,
    checkedAt: event.action === "check" ? updatedAt : null,
    lastError: event.result
      ? null
      : "Podcast Index has not returned a listing yet. Try checking again later.",
  };
}
