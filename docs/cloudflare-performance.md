# Cloudflare performance verification

Each podcast has a SQLite-backed Durable Object. Public RSS and media are served directly from R2, so these workloads measure management queries and publication work in local workerd, not listener traffic or production billing. The row, query and write budgets per case are in `bench/cloudflare-cases.ts`.

```sh
npm ci
npm run build
npm run check:bench
npm run bench:cloudflare
```

Historical reports in `docs/benchmarks` describe different workloads; do not treat them as a matching baseline or replace them automatically. Compare timings only for matching workloads and environments. Local workerd has no production network latency and cannot establish a Cloudflare bill or Free-plan suitability. [Benchmark workflow](performance.md).
