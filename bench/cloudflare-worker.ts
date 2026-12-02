import assert from "node:assert/strict";
import { Effect, Schema } from "effect";
import type { Episode } from "@podstead/contracts";
import { transitionRelease } from "@podstead/core";
import { Podcast } from "../src/podcast";
import { ReleaseService } from "../src/release-service";
import {
  Fixture,
  identifier,
  publishingRelease,
  seedDatabase,
  slug,
  time,
} from "./cloudflare-fixtures";

export class BenchmarkPodcast extends Podcast {
  private service: ReleaseService;
  private reads: Array<
    Pick<SqlStorageCursor<Record<string, SqlStorageValue>>, "rowsRead" | "rowsWritten">
  > = [];
  private revisionQueries = 0;
  private pendingQueries = 0;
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
      this.pendingQueries += Number(
        query.startsWith("SELECT document FROM releases WHERE json_extract(document,'$.status')"),
      );

      return cursor;
    };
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

      const fixture = Schema.decodeUnknownSync(Fixture)(url.searchParams.get("fixture"));
      await this.seedAssets(seedDatabase(this.service, count, fixture));

      return Response.json({ ready: true });
    }

    if (action?.startsWith("prepare-")) {
      this.prepare(action);

      return Response.json({ ready: true });
    }

    if (action === "verify-indexes") {
      const total = this.ctx.storage.sql
        .exec<{ count: number }>("SELECT COUNT(*) AS count FROM releases")
        .one().count;

      assert.equal(total, count);
      assert.equal(
        this.service.store.firstAcceptance(identifier(1)),
        url.searchParams.get("fixture") === "episode-history" ? time : null,
      );
      assert.equal(this.service.list("").items.length, Math.min(count, 50));

      return Response.json({ ready: true });
    }

    this.reads = [];
    this.revisionQueries = 0;
    this.pendingQueries = 0;
    const items = await this.measure(action, count);

    let rowsRead = 0;
    let rowsWritten = 0;

    for (const cursor of this.reads) {
      rowsRead += cursor.rowsRead;
      rowsWritten += cursor.rowsWritten;
    }

    return Response.json({
      items,
      rowsRead,
      rowsWritten,
      revisionQueries: this.revisionQueries,
      pendingQueries: this.pendingQueries,
    });
  }
  private prepare(action: string) {
    const sql = this.ctx.storage.sql;

    switch (action) {
      case "prepare-publication":
        this.service.store.tx.saveRelease(
          publishingRelease(10_000, this.service.store.tx.manifest()),
        );
        break;
      case "prepare-retry-show":
      case "prepare-retry-episode":
        this.service.store.tx.saveRelease(
          transitionRelease(
            publishingRelease(
              10_000,
              this.service.store.tx.manifest(),
              action === "prepare-retry-episode" ? identifier(1) : null,
            ),
            { type: "publication-failed", message: "Retry benchmark" },
          ),
        );
        break;
      case "prepare-index-build":
        sql.exec(
          "DROP INDEX IF EXISTS releases_pending; DROP INDEX IF EXISTS releases_acceptance; DROP INDEX IF EXISTS releases_episode_acceptance",
        );
        break;
      case "prepare-index-upgrade":
        sql.exec("DROP INDEX IF EXISTS releases_episode_acceptance");
        sql.exec(`CREATE INDEX IF NOT EXISTS releases_acceptance ON releases(json_extract(document,'$.episodeId'),id)
          WHERE json_extract(document,'$.acceptedAt') IS NOT NULL AND json_extract(document,'$.status') != 'cancelled'`);
        break;
      default:
        throw new Error("Unknown benchmark preparation.");
    }
  }
  private async measure(action: string | null, count: number): Promise<number> {
    switch (action) {
      case "pending":
        return this.service.pending().length;
      case "episode":
        return this.getEpisode(identifier(1)) ? 1 : 0;
      case "history":
        return this.service.list("").items.length;
      case "history-late":
        return this.service.list(identifier(Math.floor(count * 0.9))).items.length;
      case "snapshot": {
        const result = this.snapshot();
        assert.equal(result.stats.total, count);
        assert.equal(result.stats.scheduled, count);
        assert.equal(result.stats.live, 0);
        assert.equal(result.next !== null, count > 50);
        assert.ok(result.episodes.every((e) => e.status === "scheduled" && e.approvedAt === time));

        return result.episodes.length;
      }

      case "retry-show":
      case "retry-episode":
        return this.retry();
      case "index-build":
      case "index-upgrade":
      case "index-reopen":
        this.service = new ReleaseService(this.ctx.storage, this.env);

        return 1;
      case "publication": {
        await Effect.runPromise(this.service.alarm());
        const feed = await this.env.PUBLIC.get(`shows/${slug}/feed.xml`);
        assert.ok(feed, "Publication did not create a feed.");

        return (await feed.text()).split("<item>").length - 1;
      }

      default:
        throw new Error("Unknown benchmark operation.");
    }
  }
  private retry() {
    const tx = this.service.store.tx;
    const current = tx.release(identifier(10_001));
    assert.ok(current);
    tx.saveRelease(transitionRelease(current, { type: "retry-publication" }));
    const saved = tx.release(current.id);
    assert.ok(saved?.status === "publishing");
    assert.equal(saved.attempts, 2);
    assert.equal(saved.error, current.error);
    assert.deepEqual(saved.snapshot, current.snapshot);

    return Object.keys(saved.snapshot.episodes).length;
  }
}

export default {
  fetch(request: Request, env: { BENCHMARKS: DurableObjectNamespace<BenchmarkPodcast> }) {
    return env.BENCHMARKS.getByName(new URL(request.url).pathname).fetch(request);
  },
};
