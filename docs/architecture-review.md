# Architecture review — 2026-11-28

The three proposed improvements are implemented: shared upload orchestration, task outcomes with separate follow-up recovery, and release policy owned by the release module. Repeated review then traced failure and retry paths through their callers and fixed the concrete defects below.

## Changes

| Area           | Result                                                                                                                                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Uploads        | Standalone HTTP and inline MCP Apps use the same SDK transfer implementation. Adapters own transport and credential policy. Resume receipts, declared bytes, part sizes and completed asset identity are checked. |
| Task outcomes  | A completed command stays successful if readiness, preview or host delivery fails. Recovery retries only failed follow-up work. Saves and creation preserve edits made while waiting.                             |
| Releases       | Canonical release reads, retry policy and receipt replay live with release mutations. Publication retains exact revisions, original timestamps and frozen generations.                                            |
| Input handling | JSON, OAuth forms and provider responses share bounded stream reading. Cleanup failure cannot hide an oversized-body error. Malformed command requests return non-retryable client errors.                        |
| Contracts      | Operation decoding derives from the schema registry. Persisted feedback and publication state are validated at their entry points.                                                                                |
| Lint           | Cloudflare's pinned config supplies maintained checks, with the existing anti-slop and native correctness safeguards preserved. Regression tests protect replacement-rule behavior and the old native policy.     |

## Defects closed by subsequent passes

- Completing a transfer checks its declared file and part sizes. Invalid completion records an aborted transfer before deleting its object.
- Upload-scoped credentials cannot enter legacy upload initialization. Completion rejects unsupported HTTP methods.
- Malformed completion requests preserve valid progress; lost acknowledgements resume the same attempt without retransmitting completed parts.
- Upload attempts are independent of metadata edits. A different file or terminal conflict starts a fresh attempt; selecting the same file again still triggers its input event.
- Optional preview and readiness failures leave content editable. Each recovered capability clears its own warning; initial load failures offer retry.
- Show setup prepares a show-only release even when an episode identifier is present in the view URL.
- Conflict notices retain the domain's specific explanation and the user's edits.
- Test projects declare their actual Worker and browser environments. Test credentials are explicit fixtures, so checks do not depend on locally generated secret bindings.

## Verification

Builds, application and test type checks, owned-source lint, formatting, UI source guardrails, Worker integration tests, installer/client tests, SQLite tests, package contracts, browser flows, screenshot comparisons and artwork-editor tests passed. The clean packed-package consumer and Worker deployment dry run passed. Vendored plugin files match their recorded hashes.

The suites contain 200 passing tests:

| Suite                                   | Passed |
| --------------------------------------- | -----: |
| Worker integration                      |     70 |
| Installer, SDK and lint policy          |     39 |
| SQLite storage                          |      2 |
| Package contracts                       |      3 |
| Chromium and WebKit flows               |     44 |
| Task-view screenshot comparisons        |     13 |
| Artwork editor behavior and screenshots |     29 |

The upload and save regressions exercise both Chromium and WebKit. Current task renders were inspected at 320, 390 and 1280 pixels in light and dark modes, including saved-with-warning and load-error states, plus the distribution sibling. No horizontal overflow was observed. Two screenshot references changed after inspection: the unavailable standalone return action was removed, and conflict text now retains the specific error. Comparison tolerances are unchanged.

An unrelated, untracked `sites/landing/` project was left untouched and excluded only from this local lint invocation. No repository lint exclusion was added for it. CI checks every committed owned source file.

## Stopping point

The final pass found no further actionable defects in the reviewed paths. The compatibility HTTP/MCP interfaces, storage identities, legacy projections and distribution storage access remain because existing clients and tests use them. Removing them requires a compatibility decision; replacing them with forwarding modules would add indirection without hiding policy.

This is a bounded review with regression evidence, not a claim that all possible defects are eliminated. No Cloudflare deployment or podcast-platform registration was performed.
