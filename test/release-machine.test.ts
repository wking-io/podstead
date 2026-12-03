import { Deferred, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  ReleaseStateSchema,
  idlePublisherAlarm,
  planPublication,
  proposeRelease,
  publicationAlarm,
  transitionAcceptance,
  transitionPublisherRun,
  transitionRelease,
} from "@podstead/core";
import type { ReleaseEvent } from "@podstead/core";

const time = "2026-11-28T12:00:00.000Z";

const now = Date.parse(time);

const episodeId = "00000000-0000-4000-8000-000000000002";

const authorization = { actor: "owner", authority: ["owner"], acceptedAt: time };

const manifest = { generation: 0, show: null, episodes: {} };

const proposal = (showRevision: number | null = 1) =>
  proposeRelease({
    id: "00000000-0000-4000-8000-000000000001",
    slug: "machine-show",
    showRevision,
    episodeId,
    episodeRevision: 1,
    expectedShow: null,
    expectedEpisode: null,
    withdraw: false,
    actor: "owner",
    createdAt: time,
  });

function states() {
  const prepared = proposal();
  const queued = transitionRelease(prepared, { type: "publish", ...authorization });
  const publishing = transitionRelease(queued, { type: "activate", manifest, now });
  const completed = transitionRelease(publishing, { type: "publication-completed", at: time });
  const cancelled = transitionRelease(queued, { type: "cancel" });

  const conflicted = transitionRelease(queued, {
    type: "base-conflicted",
    message: "Released state changed.",
  });

  return { prepared, queued, publishing, completed, cancelled, conflicted };
}

describe("release lifecycle", () => {
  it("freezes one manifest and retains it through failure and retry", () => {
    const { publishing } = states();
    expect(manifest).toEqual({ generation: 0, show: null, episodes: {} });
    expect(publishing.snapshot).toEqual({
      generation: 1,
      show: 1,
      episodes: { [episodeId]: { revision: 1, publishedAt: time } },
      firstPublishedAt: time,
    });

    const failed = transitionRelease(publishing, {
      type: "publication-failed",
      message: "Lost acknowledgement.",
    });

    const retried = transitionRelease(failed, { type: "retry-publication" });
    expect(retried.snapshot).toEqual(publishing.snapshot);
    expect(retried.attempts).toBe(2);
    expect(transitionRelease(retried, { type: "cancel" })).toBe(retried);
    const completed = transitionRelease(retried, { type: "publication-completed", at: time });
    expect(completed.error).toBeNull();
    expect(completed.snapshot).toEqual(publishing.snapshot);
    expect(completed.completedAt).toBe(time);
    expect(Schema.is(ReleaseStateSchema)(completed)).toBe(true);
  });

  it("rejects publication events on proposals and terminal releases", () => {
    const { prepared, completed, cancelled, conflicted } = states();

    const events: Array<ReleaseEvent> = [
      { type: "activate", manifest, now },
      { type: "retry-publication" },
      { type: "publication-failed", message: "Failure" },
      { type: "publication-completed", at: time },
    ];

    for (const state of [prepared, completed, cancelled, conflicted]) {
      for (const event of events) {
        expect(() => transitionRelease(state, event)).toThrow();
      }
    }

    for (const state of [completed, cancelled, conflicted]) {
      expect(transitionRelease(state, { type: "cancel" })).toBe(state);
      expect(() => transitionRelease(state, { type: "publish", ...authorization })).toThrow();
    }
  });

  it("requires an episode-only future schedule and prevents early activation", () => {
    const at = new Date(now + 60_000).toISOString();
    expect(() =>
      transitionRelease(proposal(), { type: "schedule", ...authorization, at }),
    ).toThrow();
    expect(() =>
      transitionRelease(proposal(null), { type: "schedule", ...authorization, at: time }),
    ).toThrow();
    const scheduled = transitionRelease(proposal(null), { type: "schedule", ...authorization, at });
    expect(() => transitionRelease(scheduled, { type: "activate", manifest, now })).toThrow();
    expect(planPublication([scheduled], now)).toEqual({ kind: "waiting", at: now + 60_000 });
    expect(publicationAlarm(planPublication([scheduled], now), now)).toEqual({
      kind: "arm",
      at: now + 60_000,
    });
    expect(planPublication([scheduled], now + 60_000).kind).toBe("activate");
    expect(transitionRelease(scheduled, { type: "cancel" }).status).toBe("cancelled");
  });

  it("rehydrates recorded authority and both cancelled forms", () => {
    const scheduled = transitionRelease(proposal(null), {
      type: "schedule",
      actor: "owner",
      authority: ["releases:schedule"],
      acceptedAt: time,
      at: new Date(now + 60_000).toISOString(),
    });

    const proposals = [
      ...Object.values(states()),
      scheduled,
      transitionRelease(proposal(), { type: "cancel" }),
      transitionRelease(scheduled, { type: "cancel" }),
    ];

    for (const value of proposals) {
      expect(
        Schema.decodeUnknownSync(Schema.fromJsonString(ReleaseStateSchema))(JSON.stringify(value)),
      ).toEqual(value);
    }
  });

  it("rejects persisted lifecycle combinations that cannot have occurred", () => {
    const { prepared, queued, publishing, completed, cancelled } = states();

    const invalid = [
      { ...prepared, acceptedAt: time },
      { ...prepared, episodeRevision: null },
      { ...queued, authority: [] },
      { ...queued, snapshot: publishing.snapshot },
      { ...publishing, snapshot: null },
      { ...publishing, snapshot: { ...publishing.snapshot, show: null } },
      { ...publishing, attempts: 0 },
      { ...completed, completedAt: null },
      { ...completed, error: "Failed" },
      { ...cancelled, snapshot: publishing.snapshot },
    ];

    for (const value of invalid) {
      expect(Schema.is(ReleaseStateSchema)(value)).toBe(false);
    }
  });

  it("resumes the frozen generation before selecting another accepted release", () => {
    const { publishing, queued, prepared, cancelled } = states();
    const other = { ...queued, id: "00000000-0000-4000-8000-000000000003" };
    expect(planPublication([other, publishing], now)).toEqual({
      kind: "resume",
      release: publishing,
    });
    expect(() => planPublication([publishing, { ...publishing, id: other.id }], now)).toThrow();
    const idle = planPublication([prepared, cancelled], now);
    expect(idle).toEqual({ kind: "idle" });
    expect(publicationAlarm(idle, now)).toEqual({ kind: "sleep" });
  });
});

describe("publisher coordination", () => {
  it("keeps the wake protected until every overlapping acceptance finishes", () => {
    const first = transitionAcceptance({ kind: "idle" }, { type: "started", id: "first" });
    const both = transitionAcceptance(first, { type: "started", id: "second" });
    expect(() => transitionAcceptance(both, { type: "started", id: "first" })).toThrow();
    const remaining = transitionAcceptance(both, { type: "finished", id: "first" });
    expect(idlePublisherAlarm(remaining, now)).toEqual({ kind: "arm", at: now + 1000 });
    const idle = transitionAcceptance(remaining, { type: "finished", id: "second" });
    expect(idlePublisherAlarm(idle, now)).toEqual({ kind: "sleep" });
    expect(() => transitionAcceptance(idle, { type: "finished", id: "second" })).toThrow();
  });

  it("permits only one publisher run and returns to idle after it finishes", () => {
    const completion = Deferred.makeUnsafe<void, Error>();
    const running = transitionPublisherRun({ kind: "idle" }, { type: "started", completion });
    expect(running).toEqual({ kind: "running", completion });
    expect(() => transitionPublisherRun(running, { type: "started", completion })).toThrow();
    const idle = transitionPublisherRun(running, { type: "finished" });
    expect(idle).toEqual({ kind: "idle" });
    expect(() => transitionPublisherRun(idle, { type: "finished" })).toThrow();
  });
});
