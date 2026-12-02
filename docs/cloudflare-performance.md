# Cloudflare performance verification

Each podcast has a SQLite-backed Durable Object. Public RSS and media are served directly from R2; the workloads here measure management queries and publication work in local workerd, not listener traffic or production billing.

## Current v0.1 workloads

`npm run bench:cloudflare` runs 42 cases across 10, 100 and 1000 records with isolated temporary storage. The suite measures empty pending queues over completed history, paginated and late history reads, direct episode reads, full active queues, episode pages, frozen publication, persisted retries, index construction and reopening.

The partial pending-release index excludes terminal history. Episode reads use the primary key and do not reconstruct retired status fields. Publication loads only the revisions selected by the feed limit while retaining the entire released manifest.

The v0.1 cleanup removed the unused first-acceptance query and its index, together with old-index replacement workloads. Historical reports in `docs/benchmarks` describe different workloads; do not treat them as a matching performance baseline or replace them automatically.

## Observed query work

The local verification on 2 December 2026 used Node 25.8.0. At 1000 records:

| Operation                                          | Rows read | Rows written |
| -------------------------------------------------- | --------: | -----------: |
| Empty pending queue over completed history         |         1 |            0 |
| First history page with lookahead                  |        51 |            0 |
| Direct episode read                                |         1 |            0 |
| Publish a ten-episode feed from a larger archive   |        18 |            5 |
| Persist a publication retry                        |         3 |            2 |
| Read an active episode page                        |      2054 |            0 |
| Construct the pending index over completed history |      1002 |            1 |
| Reopen initialized storage                         |         1 |            0 |

The active-page read includes the real queue and count work; it does not skip scheduled releases. The benchmark enforces expected results, one queue query per page, bounded rows, retry write limits, exact feed item counts and frozen publication behavior. Timings and runtime details are written to `test-results/benchmarks/`.

## Reproduce

```sh
npm ci
npm run build
npm run check:bench
npm run bench:cloudflare
```

Use the declared Node runtime for release qualification. Compare timings only for matching workloads and environments. Local workerd has no production network latency and cannot establish a Cloudflare bill or Free-plan suitability. [Benchmark workflow](performance.md).
