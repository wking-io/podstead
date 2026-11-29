import { Schema } from "effect";
import { Episode, Show } from "@r2cast/contracts";
import type { Manifest } from "@r2cast/contracts";
import { proposeRelease, transitionRelease } from "@r2cast/core";
import { Podcast } from "../src/podcast";
import { ReleaseService } from "../src/release-service";

const time = "2026-11-28T12:00:00.000Z";

const slug = "benchmark-show";

const identifier = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;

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

function release(index: number, snapshot: Manifest) {
  const proposed = proposeRelease({
    id: identifier(index + 1),
    slug,
    showRevision: 1,
    episodeId: null,
    episodeRevision: null,
    expectedShow: 1,
    expectedEpisode: null,
    withdraw: false,
    actor: "owner",
    createdAt: time,
  });

  const queued = transitionRelease(proposed, {
    type: "publish",
    actor: "owner",
    authority: ["owner"],
    acceptedAt: time,
  });

  return transitionRelease(queued, { type: "activate", manifest: snapshot, now: Date.parse(time) });
}

export class BenchmarkPodcast extends Podcast {
  private service: ReleaseService;
  private reads: Array<
    Pick<SqlStorageCursor<Record<string, SqlStorageValue>>, "rowsRead" | "rowsWritten">
  > = [];
  private revisionQueries = 0;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.initialize(slug);
    this.service = new ReleaseService(ctx.storage, env);
    const exec = ctx.storage.sql.exec.bind(ctx.storage.sql);
    ctx.storage.sql.exec = <T extends Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: Array<SqlStorageValue>
    ) => {
      const cursor = exec<T>(query, ...bindings);
      this.reads.push(cursor);
      this.revisionQueries += Number(query.startsWith("SELECT document FROM podcast_revisions"));

      return cursor;
    };
  }
  private seed(count: number, history: boolean) {
    const sql = this.ctx.storage.sql;
    const episodes = Array.from({ length: history ? 10 : count }, (_, i) => episode(i));

    const manifest: Manifest = {
      generation: 1,
      show: 1,
      episodes: Object.fromEntries(episodes.map((e) => [e.id, { revision: 1, publishedAt: time }])),
    };

    this.ctx.storage.transactionSync(() => {
      sql.exec("DELETE FROM releases; DELETE FROM podcast_revisions; DELETE FROM episodes;");
      sql.exec("UPDATE config SET document=? WHERE id=1", JSON.stringify(show));
      sql.exec(
        "INSERT INTO podcast_revisions VALUES ('show', ?, 1, ?)",
        slug,
        JSON.stringify(show),
      );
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

      if (history) {
        for (let i = 0; i < count; i++) {
          this.service.store.tx.saveRelease(
            transitionRelease(release(i, manifest), { type: "publication-completed", at: time }),
          );
        }
      }
    });

    return { episodes, manifest };
  }
  private async seedAssets(episodes: ReadonlyArray<Episode>) {
    await this.env.PUBLIC.put(`media/${slug}/${identifier(0)}.png`, "image", {
      httpMetadata: { contentType: "image/png" },
    });

    for (const e of episodes.slice(-10)) {
      await this.env.PUBLIC.put(`media/${slug}/${e.id}.mp3`, "ID3xx", {
        httpMetadata: { contentType: "audio/mpeg" },
      });
    }
  }
  async fetch(request: Request) {
    const url = new URL(request.url);
    const action = url.searchParams.get("action");
    const count = Number(url.searchParams.get("count"));

    if (action === "seed") {
      if (![10, 100, 1000].includes(count)) {
        throw new Error("Unsupported fixture size.");
      }

      const fixture = this.seed(count, url.searchParams.get("history") === "true");
      await this.seedAssets(fixture.episodes);

      return Response.json({ ready: true });
    }

    if (action === "reset") {
      this.service.store.tx.saveRelease(release(10_000, this.service.store.tx.manifest()));

      return Response.json({ ready: true });
    }

    this.reads = [];
    this.revisionQueries = 0;
    let items: number;

    switch (action) {
      case "pending":
        items = this.service.pending().length;
        break;
      case "episode":
        items = this.getEpisode(identifier(1)) ? 1 : 0;
        break;
      case "history":
        items = this.service.list("").items.length;
        break;
      case "publication": {
        await this.service.alarm();
        const feed = await this.env.PUBLIC.get(`shows/${slug}/feed.xml`);

        if (!feed) {
          throw new Error("Publication did not create a feed.");
        }

        items = (await feed.text()).split("<item>").length - 1;
        break;
      }

      default:
        throw new Error("Unknown benchmark operation.");
    }

    let rowsRead = 0;
    let rowsWritten = 0;

    for (const cursor of this.reads) {
      rowsRead += cursor.rowsRead;
      rowsWritten += cursor.rowsWritten;
    }

    return Response.json({ items, rowsRead, rowsWritten, revisionQueries: this.revisionQueries });
  }
}

export default {
  fetch(request: Request, env: { BENCHMARKS: DurableObjectNamespace<BenchmarkPodcast> }) {
    return env.BENCHMARKS.getByName(new URL(request.url).pathname).fetch(request);
  },
};
