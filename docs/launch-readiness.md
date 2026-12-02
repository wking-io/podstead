# Podstead v0.1 release readiness

The release target is the user-owned remote MCP server, individual collaborator sign-ins, focused task views and one combined marketing/docs Worker. A local authoring workspace is optional.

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

This pre-release does not preserve earlier experimental APIs or storage. Start v0.1 with fresh resources. The importer moves supported external podcast feeds; it is not a previous-installation converter.

Local automated checks cannot certify live account configuration, arbitrary MCP clients, provider approval or npm publication. Record the actual commit, environment, commands, results and any remaining blockers for each release. Existing historical review reports remain available in Git history.

## Release automation and current landing verification

On 2 December, the remaining Linux WebKit failures were traced to slow canvas-to-canvas compositing in the interactive robot. Its 2D contexts now request read-optimized backing at creation, including intermediate layers and cached snapshots. Geometry, animation timing, test assertions, and performance budgets are unchanged.

The complete [Linux website qualification at `e42cf2f`](https://github.com/wking-io/podstead/actions/runs/46969528935) passes: 104 landing cases, two existing skips, both production animation regressions, all six documentation browser cases, artwork tests, dependency audits, and the combined website build/check. The same landing and production suites pass locally on macOS. This resolves the 11 WebKit failures in the [preceding Linux run](https://github.com/wking-io/podstead/actions/runs/46952166797).

Local lint, landing/test/benchmark types, UI guardrails, all 22 artwork tests, and all 13 reviewed task-view screenshot comparisons pass. Landing renders were inspected at 320, 390, and 1512 pixels in light/dark appearance. The artwork benchmark measures 524.3 ms median / 563.9 ms p95 against the unchanged 2,500 ms ceiling; cached suspension/resumption is 0.055 ms p95. See [the execution record](launch-execution.md#linux-webkit-compositing-fix) for diagnosis and regression evidence.

Versioned release preparation is implemented in `.github/workflows/release.yml` and [the release runbook](releases.md). It requires the application and website checks, verifies versions and immutable artifacts, tests the exact tarballs, and verifies their download in a separate job. Publication defaults off and remains held until all other launch work and final owner approval are complete. No package, placeholder, tag or GitHub release has been published by this work. GitHub environment protection, npm trusted-publisher bootstrap and live publication verification remain final setup steps.

Local release validation passes all 11 release regressions on Node 24 and 26, project and release type checks, lint, workflow validation, and an isolated installation of the exact prepared tarballs. Both consumer audits report zero findings. The second lint-fix/format pass changes no files.

The [preparation-only Release rehearsal](https://github.com/wking-io/podstead/actions/runs/46950263362) was dispatched on `f639b34` with `publish=false`. Version validation, lint, both Linux Node checks, benchmarks and visual checks passed. Its website suite failed on the preceding landing code, blocking artifact preparation and download verification. Windows jobs were still running when this record was updated. No publication approval or registry write is part of this rehearsal. Rerun the full preparation-only workflow after the landing CI failures are resolved.
