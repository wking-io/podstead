# Performance benchmarks

The benchmarks follow the [state-machine map](state-machines.md). They measure both the transitions and the work around them. Run from the repository root with Node 24.22.0+ LTS or 26.12.0+.

```sh
npm ci
npm --prefix sites/landing ci
npm run setup -- --local
npm run build
npx playwright install chromium
npm --prefix sites/landing run build:artwork
npm run bench:all
```

`npm run bench` runs the state and SDK suites. `npm run bench:browser` runs local HTTP/storage workflows, task rendering and artwork workloads. `npm run check:bench` checks the benchmark types. No Cloudflare account or provider credentials are needed; the server binds to localhost and uses a fresh temporary storage directory for each run, removed on shutdown. No directory submissions or deployments occur.

## Coverage

| Layer             | Work measured                                                                                                                                                                                                                       | Source                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Release           | Every status, persisted decoding, activation, retry, cancellation, conflict, invalid terminal events                                                                                                                                | `bench/suites/publication.ts`                                                                        |
| Publisher         | Idle/waiting/activate/resume planning, alarm decisions, overlapping acceptance, runner exclusion                                                                                                                                    | `bench/suites/publication.ts`                                                                        |
| Migration         | Not required, blocked and reconciled document decoding; reconciliation transition                                                                                                                                                   | `bench/suites/publication.ts`                                                                        |
| Transfer          | Every operation state, persisted decoding, receipts, expiry, stale callbacks, uncertain completion and terminal replay                                                                                                              | `bench/suites/transfers.ts`                                                                          |
| Directory request | Idle/requesting/retryable; provider failure, stale response and owner override                                                                                                                                                      | `bench/suites/transfers.ts`                                                                          |
| Task UI           | Every action, content-load, distribution-load, upload-selection and inline-host state                                                                                                                                               | `bench/suites/ui.ts`                                                                                 |
| Access            | Active/expired/revoked grants and reviewing/approved/granted/redirected/denied consent                                                                                                                                              | `bench/suites/authorization.ts`                                                                      |
| Installation      | Planning/applying/checking/planned/ready/failed, deployment health and journal recovery                                                                                                                                             | `bench/suites/installation.ts`, `bench/suites/legacy-upload.mjs`                                     |
| Legacy studio     | Navigation, requests, authentication, mutation, uploads and audio metadata, including timeouts                                                                                                                                      | `bench/suites/studio.mjs`                                                                            |
| Artwork           | Wordmark, font, preview and export transitions                                                                                                                                                                                      | `bench/suites/artwork.ts`; the font-ready transition uses a real FontFace in `bench/artwork.spec.ts` |
| SDK               | Sending 1/10/100 parts, resumed parts, completion, completed replay and aborted rejection                                                                                                                                           | `bench/sdk.ts`                                                                                       |
| Local Worker      | Creation through initializing/ready, replay/conflict, private read/write, real R2 upload/abort, prepared/cancelled and queued/publishing/completed releases, scheduling/cancellation, manual distribution records, grant revocation | `bench/workflows.spec.ts`                                                                            |
| Browser           | All seven task views at 390 and 1280 pixels; missing/error/recovery/success; distribution loading/empty/blocked/read-only/conflict                                                                                                  | `bench/views.spec.ts`                                                                                |
| Canvas            | Empty and populated rendering at 390/1200/2400 pixels; real font readiness and 1200-pixel PNG export                                                                                                                                | `bench/artwork.spec.ts`                                                                              |

Publication manifests, release queues and upload receipts also run at 10, 100 and 1,000 records. These cases expose growth in cloning, sorting and receipt processing.

A benchmark associated with an initial state may measure its outgoing transition. Terminal cases measure entry, replay or rejection. Every case asserts the actual production outcome; the state catalog is not a collection of fabricated timing numbers. TypeScript `Record<State, Cases>` tables make added union members fail the benchmark type check until covered. JavaScript lifecycles use explicit state tables and outcome checks.

Local workspace preparation and recovery are covered by `test/workspace.node.mjs`, interruption/resource cases in `test/effect-resources.node.mjs`, and the packed-consumer workflow in `scripts/smoke-packages.mjs`. Worker cancellation and publication recovery are covered in `test/http-body.test.ts`, `test/worker-resources.test.ts`, and `test/releases.test.ts`; operational API and backup cleanup are covered in `test/operational-resources.node.mjs`. These verify resource lifetimes alongside the existing state benchmarks; npm/network and archive I/O make setup unsuitable for the CPU microbenchmark budget. See the [workspace lifecycle](state-machines.md#local-agent-workspace).

## Reading results

JSON and Markdown reports are written to `test-results/benchmarks/`. Each result includes median, p95, minimum, maximum, sample count and operations per sample. Reports record the commit, working-tree status, OS, CPU, architecture, Node version and browser version where applicable.

State benchmarks warm up, calibrate batches to amortize timer overhead, then collect 25 samples by default. Their percentiles describe **batch-average operation time**, not individual request tail latency. Inputs are prepared outside the timed loops; every result is consumed and checked. Rejection cases include checking the expected error.

SDK cases use actual SDK serialization, validation, Effect execution and Blob slicing with an in-memory HTTP responder. They exclude network and R2 latency. SDK samples cover small 1-KiB parts to isolate per-part overhead, not broadband throughput.

Browser and Worker workloads use 20 sequential samples after three warmups. Browser navigation measurements include local requests, DOM readiness, automation overhead and two animation frames. They describe warm, synthetic local runs, not Core Web Vitals or cold production latency. Distribution error fixtures control the response; the local Worker suite uses actual local Durable Objects and R2. Migration benchmarks cover decoding and transition policy; they do not time a full historical R2 reconciliation. Consent benchmarks measure policy, not the OAuth provider's network or crypto work.

The artwork benchmark measures the same PNG encoder used by the export action, checks the output's PNG signature, and verifies one real button-triggered download. Repeated downloads hit browser limits and are deliberately excluded from the encoding timer. Pixel rendering and PNG encoding are timed inside the page. Font construction/loading is outside the font-ready transition timer.

The clock is Node's [high-resolution performance timer](https://nodejs.org/api/perf_hooks.html#performancenow), or `performance.now()` inside the browser. Do not measure these loops with a frozen Workers timer.

## Comparing changes

Run on an otherwise idle machine with the same dependencies and power settings. Do not run tests or builds concurrently with a baseline measurement.

```sh
npm run bench -- --output /tmp/podstead-before.json
# Make the code change, then:
npm run bench -- --output /tmp/podstead-after.json
npm run bench:compare -- --baseline /tmp/podstead-before.json --current /tmp/podstead-after.json
```

For browser/workflow comparisons, copy the desired report out of `test-results/benchmarks/` before the next run, then supply the two files to `bench:compare`.

Comparison rejects different environments, profiles, measurement modes, sample counts or case sets. It reports a regression when p95 grows by more than 50% **and** by more than 0.005 ms for state/SDK reports or 10 ms for browser/workflow reports. This tolerance is intentional for very small timings. Rerun a suspected regression on the same idle machine, inspect the relevant case and investigate before changing a baseline. A new case or changed workload requires a reviewed new baseline; change the profile version if workload semantics change without changing case IDs.

`--samples 5` is available for a quick state-fixture check; use the default 25 for comparisons. Baselines are explicit files, never overwritten automatically, and are not tied to one developer's laptop in git.

## CI

The `benchmarks` job runs on every push and pull request. It checks the catalog's types, executes the suites, and retains JSON/Markdown reports as the `performance-benchmarks` artifact for 30 days, including on failure. The ordinary test suite also verifies coverage, percentile calculations and baseline comparison behavior.

Broad p95 ceilings catch stalls: 25 ms per batched transition, 500 ms per simulated SDK workflow, and 2.5 seconds per browser/local HTTP workload. These ceilings are guardrails, not service-level promises. Small regressions belong in comparisons on matching machines; CI does not compare a shared Linux runner against a laptop baseline.

## Cloudflare storage workloads

Run `npm run bench:cloudflare` to exercise production podcast and publication code inside local workerd with SQLite-backed Durable Objects and R2. Its 48 cases measure release history, active queues, episode pages, publication, persisted retries and index build/replacement/reopen costs at 10, 100 and 1,000 records. It records actual SQL rows read/written, revision reads and pending queries, with budgets for reads and writes. Index fixtures are prepared outside the timer; initialization runs inside a warm object. It is included in `bench:all` and the CI benchmark job.

See [the architecture changes, before/after evidence and reproduction commands](cloudflare-performance.md). These measurements use the `cloudflare-storage-v2` profile and an external Node timer. Keep them separate from CPU-only states, browser timing and deployed Cloudflare latency.

The browser benchmark server runs `cf dev --mode browser` from `apps/worker`, with its state in a temporary directory. The runner forwards termination so the delegated Vite process exits before that directory is removed. Production builds and local tests use the same `cloudflare.config.ts` binding definitions.
