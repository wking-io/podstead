import { Schema } from "effect";
import { Episode, Show } from "@podstead/contracts";
import type { Manifest } from "@podstead/contracts";
import { proposeRelease, transitionRelease } from "@podstead/core";
import type { ReleaseService } from "../src/release-service";

export const Fixture = Schema.Literals(["history", "episode-history", "archive", "active"]);

export const time = "2026-11-28T12:00:00.000Z";

export const slug = "benchmark-show";

export const identifier = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;

const show = Schema.decodeUnknownSync(Show)({
  slug,
  title: "Benchmark",
  revision: 1,
  description: "Benchmark description",
  author: "Owner",
  email: "owner@example.com",
  feedLimit: 10,
  cover: { key: `uploads/${slug}/${identifier(0)}.png`, type: "image/png", bytes: 5 },
});

function episode(index: number) {
  const id = identifier(index + 1);

  return Schema.decodeUnknownSync(Episode)({
    id,
    guid: `urn:uuid:${id}`,
    revision: 1,
    createdAt: time,
    title: `Episode ${index}`,
    description: "Benchmark episode",
    duration: 10,
    audio: { key: `uploads/${slug}/${id}.mp3`, type: "audio/mpeg", bytes: 5 },
  });
}

function proposal(index: number, episodeId: string | null) {
  return proposeRelease({
    id: identifier(index + 1),
    slug,
    showRevision: episodeId ? null : 1,
    episodeId,
    episodeRevision: episodeId ? 1 : null,
    expectedShow: 1,
    expectedEpisode: episodeId ? 1 : null,
    withdraw: false,
    actor: "owner",
    createdAt: time,
  });
}

export function publishingRelease(
  index: number,
  snapshot: Manifest,
  episodeId: string | null = null,
) {
  const queued = transitionRelease(proposal(index, episodeId), {
    type: "publish",
    actor: "owner",
    authority: ["owner"],
    acceptedAt: time,
  });

  return transitionRelease(queued, { type: "activate", manifest: snapshot, now: Date.parse(time) });
}

export function seedDatabase(service: ReleaseService, count: number, fixture: typeof Fixture.Type) {
  const sql = service.storage.sql;
  const history = fixture === "history" || fixture === "episode-history";
  const episodes = Array.from({ length: history ? 10 : count }, (_, i) => episode(i));

  const manifest: Manifest = {
    generation: 1,
    show: 1,
    episodes:
      fixture === "active"
        ? {}
        : Object.fromEntries(episodes.map((e) => [e.id, { revision: 1, publishedAt: time }])),
  };

  service.storage.transactionSync(() => {
    sql.exec("DELETE FROM releases; DELETE FROM podcast_revisions; DELETE FROM episodes;");
    sql.exec("UPDATE config SET document=? WHERE id=1", JSON.stringify(show));
    sql.exec("INSERT INTO podcast_revisions VALUES ('show', ?, 1, ?)", slug, JSON.stringify(show));
    sql.exec("UPDATE released_manifest SET document=? WHERE id=1", JSON.stringify(manifest));

    for (const value of episodes) {
      sql.exec(
        "INSERT INTO episodes VALUES (?, ?, 'draft', NULL, ?)",
        value.id,
        JSON.stringify(value),
        value.audio?.key ?? null,
      );
      sql.exec(
        "INSERT INTO podcast_revisions VALUES ('episode', ?, 1, ?)",
        value.id,
        JSON.stringify(value),
      );
    }

    seedReleases(service, count, fixture, manifest);
  });

  return episodes;
}

function seedReleases(
  service: ReleaseService,
  count: number,
  fixture: typeof Fixture.Type,
  manifest: Manifest,
) {
  for (let i = 0; i < count; i++) {
    switch (fixture) {
      case "history":
      case "episode-history":
        service.store.tx.saveRelease(
          transitionRelease(
            publishingRelease(
              i,
              manifest,
              fixture === "episode-history" ? identifier((i % 10) + 1) : null,
            ),
            { type: "publication-completed", at: time },
          ),
        );
        break;
      case "active":
        service.store.tx.saveRelease(
          transitionRelease(
            { ...proposal(i, identifier(i + 1)), expectedEpisode: null },
            {
              type: "schedule",
              at: "2030-01-01T00:00:00.000Z",
              actor: "owner",
              authority: ["owner"],
              acceptedAt: time,
            },
          ),
        );
        break;
      case "archive":
        break;
    }
  }
}
