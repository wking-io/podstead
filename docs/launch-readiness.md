# Podstead v0.1 release readiness

The release target is the user-owned remote MCP server, individual collaborator sign-ins, focused task views and one combined marketing/docs Worker. A local authoring workspace is optional.

## Published December 4, 2026

Podstead 0.1.0 shipped from `01e9ce9`. The SDK, UI, CLI and installer each resolved to `0.1.0` through npm's `latest` tag. All four public tarballs matched the release manifest, and each npm provenance statement identified the tagged commit. The GitHub release includes the manifest and all four tarballs. [Release](https://github.com/wking-io/podstead/releases/tag/v0.1.0) · [GitHub Actions run](https://github.com/wking-io/podstead/actions/runs/47362363426)

An anonymous install of `@podstead/cli` and `@podstead/installer` in an empty directory started the local server, connected the CLI, created a podcast, and opened its setup view with the saved title. The production site served the matching installation and local trial guides. [Local quick start](https://podstead.wking.dev/docs/start/local/) · [Hosted installation](https://podstead.wking.dev/docs/start/install/)

The custom-domain Cloudflare rehearsal at `14d645a` verified that a collaborator could access the assigned show and preview uploaded media. Revoking membership denied the existing browser session and OAuth token (401), and denied the previously issued upload and preview (403). The owner retained access. The four package tarballs from that rehearsal matched the published tarballs.

## Gates for the release commit

- Build, strict type checks, lint, UI guardrails, Worker tests, installer/storage/package-consumer tests, browser behavior and reviewed visual comparisons pass on the declared Node version.
- A fresh Cloudflare account deployment verifies DNS/TLS, Access identity, owner setup and collaborator sign-in. An unlisted sign-in has no access. Cross-show requests and permission escalation fail. Membership revocation stops delegated OAuth calls, uploads and previews.
- Publication, scheduling, cancellation, corrections and withdrawal preserve frozen revisions and media identities. Accepted schedules require explicit cancellation after access revocation.
- The combined website serves landing at `/` and docs at `/docs/` from one Worker. Built links, Markdown, search, operation schemas and onboarding resolve at the production paths.
- Package publication, deployment and documentation use the same reviewed version. Source-built packages currently use version 0.1.0; npm publication is a separate release action.
- Backups cover metadata, media and installation state, with an actual recovery rehearsal and an identified maintainer.
- External RSS import is tested independently, including full-archive comparison and cutover authorization.
- Social metadata, OG image and OG video are reviewed on the release site. Deleted experiments are not release artifacts.

## Explicit limits

Start v0.1.0 with fresh resources. Earlier experimental installations require a fresh setup. The importer moves supported external podcast feeds.

Local automated checks cannot certify live account configuration, arbitrary MCP clients, provider approval or npm publication. Record the actual commit, environment, commands, results and any remaining blockers for each release. Existing historical review reports remain available in Git history.

## December 2 qualification record

On 2 December, the remaining Linux WebKit failures were traced to slow canvas-to-canvas compositing in the interactive robot. Its 2D contexts now request read-optimized backing at creation, including intermediate layers and cached snapshots. Geometry, animation timing, test assertions, and performance budgets are unchanged.

The complete [Linux website qualification at `e42cf2f`](https://github.com/wking-io/podstead/actions/runs/46969528935) passes: 104 landing cases, two existing skips, both production animation regressions, all six documentation browser cases, artwork tests, dependency audits, and the combined website build/check. The same landing and production suites pass locally on macOS. This resolves the 11 WebKit failures in the [preceding Linux run](https://github.com/wking-io/podstead/actions/runs/46952166797).

Local lint, landing/test/benchmark types, UI guardrails, all 22 artwork tests, and all 13 reviewed task-view screenshot comparisons pass. Landing renders were inspected at 320, 390, and 1512 pixels in light/dark appearance. The artwork benchmark measures 524.3 ms median / 563.9 ms p95 against the unchanged 2,500 ms ceiling; cached suspension/resumption is 0.055 ms p95. See [the execution record](launch-execution.md#linux-webkit-compositing-fix) for diagnosis and regression evidence.

The release workflow required application and website checks, tested the exact tarballs and verified their download in a separate job. At this point, GitHub environment protection, npm trusted publishing and live publication verification were still pending. [Release runbook](releases.md)

Local release validation passes all 11 release regressions on Node 24 and 26, project and release type checks, lint, workflow validation, and an isolated installation of the exact prepared tarballs. Both consumer audits report zero findings. The second lint-fix/format pass changes no files.

The preparation-only rehearsal on `f639b34` passed version validation, lint, both Linux Node checks, benchmarks and visual checks. Its website suite failed on the preceding landing code and blocked artifact preparation. The December 4 rehearsal on `14d645a` passed all checks, including Windows, tarball consumer installation and download verification. [Initial rehearsal](https://github.com/wking-io/podstead/actions/runs/46950263362) · [Passing rehearsal](https://github.com/wking-io/podstead/actions/runs/47356087397)
