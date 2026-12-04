# Performance benchmarks

The benchmarks cover the workflows in the [state-machine map](state-machines.md). Run from the repository root:

```sh
npm ci
npm --prefix sites/landing ci
npm run setup -- --local
npm run build
npx playwright install chromium
npm --prefix sites/landing run build:artwork
npm run bench:all
```

`npm run bench` runs the state and SDK suites, `npm run bench:browser` the local HTTP, task-view and artwork workloads, and `npm run bench:cloudflare` the storage workloads in local workerd. No Cloudflare account or credentials are needed. Reports are written to `test-results/benchmarks/`.

State and SDK percentiles describe batch-average operation time, not request tail latency. Browser timings are warm synthetic local runs, not Core Web Vitals or production latency. Keep network simulations, local Worker timings and browser timings separate.

## Comparing changes

Run on an otherwise idle machine with the same dependencies and power settings, with no tests or builds running concurrently.

```sh
npm run bench -- --output /tmp/podstead-before.json
npm run bench -- --output /tmp/podstead-after.json
npm run bench:compare -- --baseline /tmp/podstead-before.json --current /tmp/podstead-after.json
```

For browser and workflow comparisons, copy the report out of `test-results/benchmarks/` before the next run. Rerun a suspected regression on the same idle machine and investigate before changing a baseline. A new case or changed workload needs a reviewed new baseline; change the profile version if workload semantics change without changing case IDs.

CI p95 ceilings catch stalls only. They are not service-level promises, and CI does not compare a shared runner against a laptop baseline.
