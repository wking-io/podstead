# Cloudflare performance evidence

The measured improvements bound release queries by active work or page size and bound episode revision reads by the feed limit. They preserve full history, frozen publication snapshots, feed ordering, authorization, and retry behavior.

The deployed architecture puts one SQLite-backed Durable Object behind each podcast. The API Worker calls it through bindings; public media uses the R2 custom domain directly, as configured in `infra/stack.ts`. Public downloads do not traverse the podcast object. The useful target here is the podcast's control and publishing work.

Cloudflare exposes actual SQLite rows read and written on each query cursor. Indexes can reduce scanned rows, with additional storage and index writes. Durable Object duration also includes time spent awaiting external I/O. These are infrastructure costs that CPU-only state-transition benchmarks cannot capture. See [SQLite cursor metrics](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), [index tradeoffs](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/#indexes-in-sqlite), and [Durable Object billing](https://developers.cloudflare.com/durable-objects/platform/pricing/).

## Completed-history improvements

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

The completed-history evidence above used the v1 harness from commit `5e661d571db3b1679396e32a6f3e64785c5ac6d2`, with production source from `c85fc5285e7820f1a3559db1b67ac9f5ad54ffc0`. Reproducing that historical experiment requires that harness. The current v2 harness covers the additional workloads below and compares against production source from `5e661d571db3b1679396e32a6f3e64785c5ac6d2`. No deployment, account credentials or production writes are required.

```sh
npm run bench:cloudflare -- --source-ref 5e661d571db3b1679396e32a6f3e64785c5ac6d2 --output /tmp/cloudflare-before.json
npm run bench:cloudflare -- --output /tmp/cloudflare-after.json
npm run bench:compare -- --baseline /tmp/cloudflare-before.json --current /tmp/cloudflare-after.json
```

Reports include JSON and Markdown timings plus a sibling `.operations.json` file. CI runs the current workload and enforces storage-read and revision-query budgets in addition to outcome assertions and a broad local latency ceiling. Historical-source runs retain outcome assertions but omit the new performance budgets so an older implementation can be measured honestly.

These are local runtime measurements, not deployed edge latency or a dollar-cost forecast. They exclude Internet transit, Cloudflare Access, regional R2 latency, CDN behavior, contention, cold starts and production media sizes. The row-count reductions are deterministic evidence of less storage work; the latency ratios describe these specific warm workloads.

## Active queues and index tradeoffs

The v2 follow-up compares against the first indexed implementation, commit `5e661d571db3b1679396e32a6f3e64785c5ac6d2`. Median values below are the medians of three independent run medians, using the same runtime and harness for both implementations.

| Workload                                               |    Before |   After | SQLite rows read, before → after |
| ------------------------------------------------------ | --------: | ------: | -------------------------------: |
| List episodes with 10 scheduled releases               |   1.02 ms | 0.62 ms |                         183 → 53 |
| List 50 episodes with 100 scheduled releases           |  14.07 ms | 1.39 ms |                      5,554 → 354 |
| List 50 episodes with 1,000 scheduled releases         | 124.57 ms | 3.61 ms |                   53,254 → 2,154 |
| Read all 1,000 pending releases                        |   2.66 ms | 2.71 ms |                    1,000 → 1,000 |
| Retry a show release with a 1,000-episode snapshot     |   2.57 ms | 2.55 ms |                            3 → 3 |
| Retry an episode release with a 1,000-episode snapshot |   2.50 ms | 2.55 ms |                            3 → 3 |
| Later page of 1,000 historical releases                |   0.65 ms | 0.64 ms |                          51 → 51 |

For the largest episode list, median run p95 fell from 125.48 ms to 3.87 ms. Pending queries fell from 52 to one: episode rows, counts and publication status now share one request-local queue read. The manifest is also read once, and the page uses the episode documents already selected by SQLite. There is no cross-request cache. Regression tests cover page boundaries, empty pages, first matching pending release, publication errors and subsequent state changes.

The acceptance index now excludes releases without an episode ID. Initialization creates `releases_episode_acceptance` and removes the old broad index in one transaction. Migration tests preserve every release, check accepted and cancelled history, verify an indexed query plan, and reopen the object. The pending index and history pagination remain in place.

| Initialization workload at 1,000 records                |  Before |   After |
| ------------------------------------------------------- | ------: | ------: |
| Build both indexes over show-only history               | 3.03 ms | 2.72 ms |
| Build both indexes over episode history                 | 3.07 ms | 3.19 ms |
| Replace the old acceptance index over show-only history | 0.29 ms | 1.48 ms |
| Replace the old acceptance index over episode history   | 0.29 ms | 1.92 ms |
| Reopen with existing indexes, episode history           | 0.32 ms | 0.29 ms |

Replacement is intentional extra work on the first initialization after upgrading; the baseline already has its own index and does no replacement. Build and replacement fixtures are prepared outside the timer before every sample. These cases time service initialization inside a warm object, not platform cold starts. Index creation still scans historical documents, and the cost grows with history.

Both retry cases still write two SQLite rows. The narrower index does not eliminate that cost. Standalone pending reads still decode the whole active queue. The consistent improvement is removing repeated reads within a page; small latency differences in the other steady-state cases are not claimed as wins.

The current suite has 48 cases across 10, 100 and 1,000 records. It includes positive and negative acceptance lookups, show-only and episode history, full active queues, actual episode pages, publication, persisted retries, late pagination, index construction, replacement and reopening. CI limits a page to one queue query, bounds total page reads by queue size plus episode count and page overhead, limits retries to two writes, and enforces index-write budgets appropriate to each history shape. Outcome assertions check returned page sizes and states, scheduled counts, retry attempts and frozen snapshots, feed item counts, and preservation of history after initialization.

[Raw v2 reports, counters and source hashes](benchmarks/cloudflare-queries.json) retain all six runs. All three comparisons pass the existing regression threshold. That broad threshold permits small changes and is not proof of zero slowdown. Native counters were stable across all samples and runs. The old implementation batches schema statements in a single SQL call, whose cursor reports only the last statement's counters; its index-construction counters are incomplete. The new implementation executes index statements separately, so do not interpret the apparent increase in those reported counters as additional work relative to the old code.

## Remaining opportunities

The full frozen manifest is still decoded, copied and sorted during publication. Completed release snapshots retain full manifests, and a consistent export still reads full history. Very large archives need a separate benchmark for manifest representation and export cost before changing those recovery and compatibility contracts.

Media promotion and chapter publication still perform serial R2 operations. Bounded concurrency could reduce object active duration, but it needs representative R2 latency and failure-injection evidence, including completion of in-flight writes before retry. This pass keeps the existing metadata checks and publication ordering.

Placement, CDN caching, upload throughput and cross-region latency need measurements on a deployed installation. Local timing evidence does not justify changing those settings.
