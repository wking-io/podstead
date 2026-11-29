import { Schema } from "effect";
import {
  TransferRecord,
  transferState,
  beginTransfer,
  finishTransfer,
} from "../../src/transfer-state";
import type { TransferState } from "../../src/transfer-state";
import { distributionState, transitionDistribution } from "../../src/distribution-state";
import type { DistributionState } from "../../src/distribution-state";
import { scenario as c, rejected } from "../harness";
import type { Cases, Suite } from "../harness";
import {
  transfer,
  writing,
  validating,
  sealing,
  aborting,
  uploaded,
  aborted,
  record,
  now,
} from "../fixtures";

const request = transitionDistribution(
  record,
  { kind: "request", revision: record.revision, feedUrl: record.feedUrl, action: "check" },
  now,
);

const states = {
  uploading: transfer,
  writing: writing.transfer,
  validating: validating.transfer,
  completing: sealing,
  aborting: aborting.transfer,
  completed: uploaded,
  aborted,
};

export const transferSuites: Array<Suite> = [
  {
    name: "transfer",
    states: {
      uploading: [
        c(
          "receipt",
          "uploading",
          () =>
            transferState(
              finishTransfer(writing.transfer, writing.id, {
                kind: "part_received",
                part: { partNumber: 1, etag: "one" },
              }),
            ).kind,
        ),
      ],
      writing: [
        c(
          "claim",
          "writing",
          () =>
            transferState(beginTransfer(transfer, { kind: "part", partNumber: 1 }, now).transfer)
              .kind,
        ),
        c("busy", "rejected", () =>
          rejected(() => beginTransfer(writing.transfer, { kind: "abort" }, now), /in progress/),
        ),
      ],
      validating: [
        c(
          "claim",
          "validating",
          () => transferState(beginTransfer(transfer, { kind: "complete" }, now).transfer).kind,
        ),
        c(
          "bad-input",
          "uploading",
          () =>
            transferState(finishTransfer(validating.transfer, validating.id, { kind: "failed" }))
              .kind,
        ),
      ],
      completing: [
        c(
          "validated",
          "completing",
          () =>
            transferState(finishTransfer(validating.transfer, validating.id, { kind: "validated" }))
              .kind,
        ),
        c(
          "uncertain",
          "completing",
          () => transferState(finishTransfer(sealing, validating.id, { kind: "failed" })).kind,
        ),
      ],
      aborting: [
        c(
          "claim",
          "aborting",
          () => transferState(beginTransfer(transfer, { kind: "abort" }, now).transfer).kind,
        ),
      ],
      completed: [
        c(
          "finish",
          "completed",
          () => transferState(finishTransfer(sealing, validating.id, { kind: "completed" })).kind,
        ),
        c("replay", "replayed", () => beginTransfer(uploaded, { kind: "complete" }, now).kind),
      ],
      aborted: [
        c(
          "finish",
          "aborted",
          () =>
            transferState(finishTransfer(aborting.transfer, aborting.id, { kind: "aborted" })).kind,
        ),
        c("replay", "replayed", () => beginTransfer(aborted, { kind: "abort" }, now).kind),
      ],
    } satisfies Record<TransferState["kind"], Cases>,
  },
  {
    name: "transfer-storage",
    states: Object.fromEntries(
      Object.entries(states).map(([state, value]) => {
        const document = JSON.stringify(value);

        return [
          state,
          [
            c(
              "decode-persisted",
              state,
              () =>
                transferState(Schema.decodeUnknownSync(TransferRecord)(JSON.parse(document))).kind,
            ),
          ] satisfies Cases,
        ];
      }),
    ),
  },
  {
    name: "transfer-recovery",
    states: {
      writing: [
        c(
          "expired-claim",
          "writing",
          () =>
            transferState(
              beginTransfer(writing.transfer, { kind: "part", partNumber: 2 }, now + 120_001)
                .transfer,
            ).kind,
        ),
        c("stale-receipt", "rejected", () =>
          rejected(
            () =>
              finishTransfer(writing.transfer, "old", {
                kind: "part_received",
                part: { partNumber: 1, etag: "old" },
              }),
            /superseded/,
          ),
        ),
      ],
      completing: [
        c(
          "retry",
          "completing",
          () =>
            transferState(beginTransfer(sealing, { kind: "complete" }, now + 120_001).transfer)
              .kind,
        ),
      ],
    },
  },
  {
    name: "directory-request",
    states: {
      idle: [
        c(
          "save-supersedes",
          "idle",
          () =>
            distributionState(
              transitionDistribution(
                request,
                {
                  kind: "save",
                  revision: request.revision,
                  feedUrl: record.feedUrl,
                  input: { status: "listed", listingUrl: "https://example.com/show", notes: "" },
                },
                now,
              ),
              now,
            ).kind,
        ),
        c(
          "response",
          "idle",
          () =>
            distributionState(
              transitionDistribution(
                request,
                { kind: "received", revision: request.revision, action: "check", result: null },
                now,
              ),
              now,
            ).kind,
        ),
        c(
          "failure",
          "idle",
          () =>
            distributionState(
              transitionDistribution(
                request,
                { kind: "failed", revision: request.revision, action: "check", message: "Offline" },
                now,
              ),
              now,
            ).kind,
        ),
      ],
      requesting: [
        c(
          "claim",
          "requesting",
          () =>
            distributionState(
              transitionDistribution(
                record,
                {
                  kind: "request",
                  revision: record.revision,
                  feedUrl: record.feedUrl,
                  action: "check",
                },
                now,
              ),
              now,
            ).kind,
        ),
        c(
          "stale-response",
          "requesting",
          () =>
            distributionState(
              transitionDistribution(
                request,
                { kind: "received", revision: 0, action: "check", result: null },
                now,
              ),
              now,
            ).kind,
        ),
      ],
      retryable: [c("expired", "retryable", () => distributionState(request, now + 30_001).kind)],
    } satisfies Record<DistributionState["kind"], Cases>,
  },
];

for (const size of [10, 100, 1000]) {
  const parts = Array.from({ length: size }, (_, i) => ({ partNumber: i + 1, etag: `etag-${i}` }));
  const large = { ...writing.transfer, bytes: transfer.partBytes * size, parts };
  transferSuites.push({
    name: `transfer-scale-${size}`,
    states: {
      uploading: [
        c(
          "replace-receipt",
          "uploading",
          () =>
            transferState(
              finishTransfer(large, writing.id, {
                kind: "part_received",
                part: { partNumber: 1, etag: "new" },
              }),
            ).kind,
        ),
      ],
    },
  });
}
