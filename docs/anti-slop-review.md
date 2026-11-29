# Code quality review — 2026-11-28

This records the initial lint cleanup. The subsequent [architecture review](architecture-review.md) includes the Cloudflare lint migration, retained safeguards and updated verification.

Every owned-source lint finding is resolved. All 18 general anti-slop rules, all 5 Effect rules, the native accumulating-spread rule and the additional correctness checks are errors. Functions have a modified cyclomatic complexity limit of 12. CI runs lint as a separate job; repository branch protection is configured separately.

The rules came from the existing Dillon Mulroy anti-slop installation in `shopify-table`. Oxlint and `@oxlint/plugins` are pinned together at 1.95.0. The plugin implementation and nested license are unchanged; [the provenance record](../tools/oxlint/anti-slop/UPSTREAM.md) identifies the recoverable source and file hashes. Generated files, dependencies and vendored tooling are excluded; application source, legacy compatibility code, tests, scripts and the standalone artwork editor are checked. No rule suppressions were added.

## Changes from the review

- Command dispatch now carries the operation and its decoded input together. Storage receipts, transfer records and API results use schemas instead of unchecked casts. The few remaining generic assertions document the correlation checked by their schemas.
- HTTP routing, release publication, migration, installer reconciliation and upload handling have focused functions for their separate responsibilities. Authentication order, upload limits, credential persistence, idempotency and frozen publication generations retain their existing behavior.
- CLI command construction omits absent optional fields and keeps unknown-field rejection at both CLI and MCP boundaries. Regression assertions cover views and validation commands without optional IDs, and malformed direct-call inputs.
- Task loading ignores results after its view is disposed. Changing task identity resets its drafts. Distribution readiness adjusts to new blockers without an effect that immediately triggers another render. Rendering is split into focused sections without extra DOM, copy or navigation.
- The artwork editor separates column deformation from image sampling. Existing pixel and export tests still pass. Test fixtures decode operation responses instead of assuming their types.
- Final review reproduced and corrected an invalid legacy timestamp edge case introduced while simplifying migration. Invalid dates remain excluded from future schedules, and the migration test covers them. Invalid OAuth consent requests also have an explicit regression check.

The legacy HTTP/MCP adapters remain because shipped clients and compatibility tests exercise them. Removing those interfaces or consolidating the legacy Zod and canonical Effect contracts needs a separate compatibility decision. This cleanup does not introduce another abstraction layer to conceal them.

## Verification

| Check                                              | Result    |
| -------------------------------------------------- | --------- |
| Lint, TypeScript, formatting, UI source guardrails | Passed    |
| Worker integration tests                           | 59 passed |
| Installer and script tests                         | 20 passed |
| Package contract tests                             | 3 passed  |
| SQLite storage tests                               | 2 passed  |
| Browser flows, Chromium and WebKit                 | 35 passed |
| Task-view screenshot comparisons                   | 13 passed |
| Artwork editor behavior and screenshot tests       | 29 passed |
| Clean packed-package consumer                      | Passed    |
| Worker deployment dry run                          | Passed    |

Current distribution, show-setup and artwork-editor renders were inspected at 320, 390 and 1280 px in light and dark modes, including empty, unavailable and conflict states. Layout, text wrapping, controls and recovery focus remained intact. All screenshot references and comparison tolerances are unchanged. The fix/format cycle is stable on a second pass, and the vendored source hashes match.

These are local verification results. No Cloudflare deployment or podcast-provider registration was performed for this cleanup.
