# Cloudflare performance evidence

The measured improvements bound release queries by active work or page size and bound episode revision reads by the feed limit. They preserve full history, frozen publication snapshots, feed ordering, authorization, and retry behavior.

The deployed architecture puts one SQLite-backed Durable Object behind each podcast. The API Worker calls it through bindings; public media uses the R2 custom domain directly, as configured in `infra/stack.ts`. Public downloads do not traverse the podcast object. The useful target here is the podcast's control and publishing work.

Cloudflare exposes actual SQLite rows read and written on each query cursor. Indexes can reduce scanned rows, with additional storage and index writes. Durable Object duration also includes time spent awaiting external I/O. These are infrastructure costs that CPU-only state-transition benchmarks cannot capture. See [SQLite cursor metrics](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), [index tradeoffs](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/#indexes-in-sqlite), and [Durable Object billing](https://developers.cloudflare.com/durable-objects/platform/pricing/).

## Results

At 1,000 historical records, the median of three independent run medians was:

| Workload                                               |   Before |   After | Speedup | SQLite rows read, before → after |
| ------------------------------------------------------ | -------: | ------: | ------: | -------------------------------: |
| Pending releases, none active                          |  7.58 ms | 0.37 ms |   20.5× |                        1,000 → 1 |
| First page of release history                          |  7.54 ms | 0.70 ms |   10.7× |                       1,000 → 51 |
| Episode metadata with historical releases              | 14.73 ms | 0.39 ms |   37.6× |                        2,003 → 4 |
| Publish a 10-episode feed from a 1,000-episode archive | 10.87 ms | 4.89 ms |    2.2× |                       1,009 → 19 |

The corresponding median run p95 values were 7.98 → 0.48 ms, 7.84 → 0.80 ms, 15.13 → 0.43 ms, and 11.85 → 5.75 ms. Publication revision queries fell from 1,001 to 11. Its measured SQLite rows written rose from 4 to 5 because of index maintenance. Storage counters were stable across all measured samples and all three runs.

[Raw reports and operation counts](benchmarks/cloudflare-storage.json) retain every run, including the 10- and 100-record cases, environment details, sample counts and individual-run percentiles.

## What changed

`releaseStore` now supplies separate pending-work and paginated-history reads. A partial index excludes terminal releases from scheduling, conflict checks, and pending-state reads. The history query applies its cursor and 51-row lookahead in SQLite before decoding documents. A second partial index locates an episode's first accepted, non-cancelled release without decoding unrelated history. Full release decoding remains available for consistent metadata exports.

The publisher sorts and limits the frozen manifest's references before loading episode documents. The manifest still retains every released episode. Feed-limit selection no longer fetches and validates documents that will not be rendered. Tests check equal-date ordering, retained archive revisions, frozen content, replay and interruption recovery.

Both indexes are created transactionally and idempotently when an existing podcast object starts on the updated code. This has a one-time backfill cost and adds index storage and write work. The benchmark measures warm requests; it does not conceal that migration cost inside request timings.

## Measurement and reproduction

`npm run bench:cloudflare` runs the actual `Podcast`, `ReleaseService`, storage adapter and publisher inside local workerd, backed by real local Durable Object SQLite and R2. It records cursor counters from the production SQL calls. Timing runs outside the Worker using Node's monotonic clock, since Workers timers do not measure synchronous CPU loops reliably. The harness uses the repository's local compatibility date, 2026-11-16; the deployment stack uses 2026-11-26. The exact installed workerd version is retained in each report.

Each workload has three warmups and 20 measured requests. The retained evidence alternates three baseline and three updated runs on the same otherwise idle machine. History fixtures contain completed releases with ten-episode snapshots. Archive fixtures contain 10, 100 or 1,000 released episode references, with the feed limited to ten. Small, already-public media objects isolate storage and publication overhead; they do not measure audio transfer throughput. Publication fixtures exercise resumption of a frozen generation and check that the full feed is written.

The baseline loads production source directly from commit `c85fc5285e7820f1a3559db1b67ac9f5ad54ffc0` while using the same current benchmark harness and dependencies. No checkout, deployment, account credentials or production writes are required.

```sh
npm run bench:cloudflare -- --source-ref c85fc5285e7820f1a3559db1b67ac9f5ad54ffc0 --output /tmp/cloudflare-before.json
npm run bench:cloudflare -- --output /tmp/cloudflare-after.json
npm run bench:compare -- --baseline /tmp/cloudflare-before.json --current /tmp/cloudflare-after.json
```

Reports include JSON and Markdown timings plus a sibling `.operations.json` file. CI runs the current workload and enforces storage-read and revision-query budgets in addition to outcome assertions and a broad local latency ceiling. Historical-source runs retain outcome assertions but omit the new performance budgets so an older implementation can be measured honestly.

These are local runtime measurements, not deployed edge latency or a dollar-cost forecast. They exclude Internet transit, Cloudflare Access, regional R2 latency, CDN behavior, contention, cold starts and production media sizes. The row-count reductions are deterministic evidence of less storage work; the latency ratios describe these specific warm workloads.

## Remaining opportunities

The full frozen manifest is still decoded, copied and sorted during publication. Completed release snapshots retain full manifests, and a consistent export still reads full history. Very large archives need a separate benchmark for manifest representation and export cost before changing those recovery and compatibility contracts.

Media promotion and chapter publication still perform serial R2 operations. Bounded concurrency could reduce object active duration, but it needs representative R2 latency and failure-injection evidence, including completion of in-flight writes before retry. This pass keeps the existing metadata checks and publication ordering.

Placement, CDN caching, upload throughput and cross-region latency need measurements on a deployed installation. Local timing evidence does not justify changing those settings.
