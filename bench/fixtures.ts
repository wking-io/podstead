import { Schema } from "effect";
import { Show, DistributionReport, Grant } from "../packages/contracts/src/index";
import { proposeRelease, transitionRelease } from "../packages/core/src/release-machine";
import { TransferRecord, beginTransfer, finishTransfer } from "../src/transfer-state";

export const time = "2026-11-28T12:00:00.000Z";

export const now = Date.parse(time);

export const authorization = { actor: "owner", authority: ["owner"], acceptedAt: time };

export const episodeId = "00000000-0000-4000-8000-000000000002";

export const proposal = (showRevision: number | null = 1) =>
  proposeRelease({
    id: "00000000-0000-4000-8000-000000000001",
    slug: "benchmark-show",
    showRevision,
    episodeId,
    episodeRevision: 1,
    expectedShow: null,
    expectedEpisode: null,
    withdraw: false,
    actor: "owner",
    createdAt: time,
  });

export const manifest = { generation: 0, show: null, episodes: {} };

export const prepared = proposal();

export const queued = transitionRelease(prepared, { type: "publish", ...authorization });

export const scheduled = transitionRelease(proposal(null), {
  type: "schedule",
  ...authorization,
  at: "2026-11-29T12:00:00.000Z",
});

export const publishing = transitionRelease(queued, { type: "activate", manifest, now });

export const completed = transitionRelease(publishing, { type: "publication-completed", at: time });

export const cancelled = transitionRelease(prepared, { type: "cancel" });

export const conflicted = transitionRelease(queued, {
  type: "base-conflicted",
  message: "Changed",
});

export const show = Schema.decodeUnknownSync(Show)({
  slug: "benchmark-show",
  title: "Benchmark",
  revision: 1,
});

export const report = Schema.decodeUnknownSync(DistributionReport)({
  feedUrl: "https://example.com/feed.xml",
  title: "Benchmark",
  ownerEmail: "owner@example.com",
  ready: false,
  checkedAt: time,
  scope: "benchmark",
  checks: [],
  providers: [
    {
      id: "apple",
      name: "Apple",
      mode: "guided",
      submitUrl: "https://example.com",
      helpUrl: "https://example.com",
      instructions: [],
      record: {
        provider: "apple",
        revision: 1,
        source: "owner",
        status: "not_submitted",
        listingUrl: "",
        notes: "",
        feedUrl: "https://example.com/feed.xml",
        updatedAt: null,
        checkedAt: null,
        lastError: null,
        pendingUntil: null,
      },
    },
  ],
});

export const record = report.providers[0].record;

export const grant = Schema.decodeUnknownSync(Grant)({
  id: "grant",
  principal: "grant",
  shows: ["benchmark-show"],
  capabilities: ["podcasts:read"],
  expiresAt: null,
  revokedAt: null,
});

export const transfer = Schema.decodeUnknownSync(TransferRecord)({
  key: "uploads/benchmark-show/00000000-0000-4000-8000-000000000003.mp3",
  uploadId: "benchmark-upload",
  partBytes: 5_242_880,
  receipt: "benchmark-receipt",
  fingerprint: "benchmark",
  principal: "owner",
  actorKind: "owner",
  slug: "benchmark-show",
  type: "audio/mpeg",
  bytes: 10_485_760,
  parts: [],
  state: "uploading",
  accessToken: "benchmark-only",
  expiresAt: now + 3_600_000,
});

export function claimed(operation: Parameters<typeof beginTransfer>[1]) {
  const result = beginTransfer(transfer, operation, now);

  if (result.kind !== "claimed") {
    throw new Error("Benchmark upload did not start.");
  }

  return result;
}

export const writing = claimed({ kind: "part", partNumber: 1 });

export const validating = claimed({ kind: "complete" });

export const sealing = finishTransfer(validating.transfer, validating.id, { kind: "validated" });

export const aborting = claimed({ kind: "abort" });

export const uploaded = finishTransfer(sealing, validating.id, { kind: "completed" });

export const aborted = finishTransfer(aborting.transfer, aborting.id, { kind: "aborted" });
