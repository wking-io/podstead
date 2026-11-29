# Podstead

Your podcasts. Your Cloudflare account. No per-show subscription.

Podstead is an MIT-licensed podcast publisher with an Effect SDK, CLI, remote and local MCP tools, and optional Kumo task views. Its SDK and CLI currently use the R2cast package names shown below. A Worker manages one SQLite Durable Object per podcast. Listeners fetch released RSS, chapters, artwork and audio directly from a public R2 bucket.

Edits create private working revisions. A release freezes exact revisions; publishing or scheduling requires an explicit capability grant. New agent credentials cannot publish by default. Accepted releases finish durably even if the initiating client disconnects. Later edits cannot change the content of an accepted release.

## Local development

Use Node.js 24.11.1 or newer and npm:

```sh
npm ci
npm run setup -- --local
npm run build
npm run dev
```

The owner API works on loopback without sign-in. Start with `node packages/cli/dist/main.js --help`. The root URL returns service discovery, not a dashboard. Use `r2cast view` or MCP `open_view` when you want a focused view composed from the Kumo component kit. Normal SDK and MCP operations never open UI automatically.

Default local and production builds include only task-view assets. The old studio source is retained solely for compatibility work; browser regression tests opt into it explicitly.

## Use and install

- [Headless workflow, SDK, CLI and UI examples](docs/headless.md)
- [Remote OAuth and local stdio MCP](docs/mcp.md)
- [Opt-in UI feedback through GitHub](docs/ui-feedback.md)
- [Alchemy installation, adoption and upgrades](docs/install.md)
- [Architecture and publication guarantees](docs/architecture.md)
- [Backups, migration and recovery](docs/operations.md)
- [Implementation evidence and remaining live checks](docs/implementation-status.md)
- [Directory distribution](docs/distribution.md)

Production setup and deployment both delegate to the Alchemy stack. Copy `infra/installation.example.json` to `installation.local.json`, configure the target account/profile and hostnames, then validate and inspect the plan before applying:

```sh
npm run build
npm run infra:validate -- --file installation.local.json
npm run infra:plan -- --file installation.local.json
npm run deploy -- --file installation.local.json
```

Alchemy needs an existing Cloudflare account with R2 enabled, a DNS zone and a Zero Trust organization. The stack creates buckets, an OAuth KV namespace, the Worker, Durable Object bindings, domains and Access applications. It can optionally create email PIN sign-in. Existing installations must use the documented adoption configuration; preserve the Worker, buckets, DO bindings and Access IDs.

## Packages

| Package                        | Contents                                                                                                    |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `@r2cast/sdk`                  | Effect operations, schemas, typed errors, injectable transport, resumable uploads                           |
| `r2cast-cli` (`r2cast` binary) | Headless commands, scoped credential files, local-file stdio adapter, packaged Alchemy/Worker/UI deployment |
| `@r2cast/ui`                   | Controlled React/Kumo primitives, seven task views, versioned registry and styles                           |

Packages are built and tested as tarballs; they have not been published to npm by this implementation. Contracts are bundled into public packages, including declaration files. No source checkout is required by a packed consumer.

## Verification

```sh
npm run build
npm run check
npm test
npm run test:storage
npm run test:installer
npm run test:packages
node scripts/smoke-packages.mjs
npm run dry-run
npx playwright install chromium
npm run test:browser
```

These checks use local storage and test fixtures; they do not deploy Cloudflare infrastructure. See the implementation status document for observed results and pending account-specific checks.

R2cast handles finished media, playback, replacement and timestamp markers. It does not edit or transcode audio. Analytics, monetization, feed import, private subscriber feeds and automated full restores remain outside this release. See [CONTRIBUTING.md](CONTRIBUTING.md).

For UI work, follow the [composition guide](docs/ui-design.md). Shared typography, layout recipes and mobile rules are also available through `list_views` and `@r2cast/ui/registry`.

## Performance

Run `npm run bench:all` after the local build and Chromium installation to measure state transitions, local Worker workflows, mobile/desktop task views and artwork rendering. Results are written to `test-results/benchmarks/` and uploaded by CI. See [the benchmark guide](docs/performance.md) for coverage, repeatable comparisons and measurement limits.
