# Launch readiness execution

Work began 1 December 2026 on `codex/launch-readiness`, from `b442b09`, in `/Users/wking/Developer/podstead-launch-readiness`. This isolates the launch fixes from the primary checkout's new launch-video compositions. The [launch checklist](launch-readiness.md) remains the release gate list.

## First batch

- Patched `cross-spawn` to 7.1.0 and `ws` to 8.23.1. The root uses its existing esbuild 0.28.2 for tsup as well. Website, landing, and launch-video lockfiles pin the patched WebSocket dependency. Docs already carried compatible overrides.
- Aligned CLI runtime checks and install docs with Node `^24.22.0 || ^26.12.0`. Added `.node-version` for 24.22.0 and a two-version CI matrix. Installer regression coverage checks both minimum versions and rejects unsupported intervening/new major lines before planning.
- Added the landing dependency installation and artwork build to benchmark CI. Fresh lint setup now installs the separate docs, landing, and launch-video dependencies and generates docs types.
- Added explicit migration tests, full landing Chromium/WebKit tests, launch-video type checks, and dependency audits to CI. Tests start separate servers on reserved test ports; another session's running preview cannot satisfy them accidentally.
- Added package READMEs, MIT licenses, descriptions, repository/issue links, and public-access metadata. The clean-consumer check verifies the files in all three tarballs and audits the installed dependency tree outside the checkout.
- Added a migration guide to the website build and linked it from onboarding. It describes private import, archive verification, limits, and separately authorized publication/cutover. Website tests now verify migration discovery and the local workspace guide. Corrected assertions that still expected the superseded UI explanation.

## Verification

Local verification uses macOS and Node 24.22.0 unless stated otherwise. Results describe this branch, not deployed production behavior.

| Check                                                                              | Result                                                                                                                             |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Local setup, Cloudflare type generation, package/application build                 | Passed                                                                                                                             |
| Root lint, application/test/benchmark types, UI source guardrails                  | Passed                                                                                                                             |
| Worker suite                                                                       | 100 passed on Node 24.22.0 and 26.12.0                                                                                             |
| Installer/helper suite                                                             | 60 original tests passed on Node 24; new runtime regression passed separately. All 61 passed on Node 26.                           |
| Migration suite                                                                    | 6 passed on both Node lines                                                                                                        |
| Storage and SDK boundary suites                                                    | 2 and 3 passed respectively                                                                                                        |
| Clean tarball consumer                                                             | Passed: package contents, isolated imports/types/browser bundle, SDK call, CLI/MCP assets, migration fixture, installer validation |
| Consumer production dependency audit                                               | Zero findings; consumer has no repository overrides                                                                                |
| Root full and production audits                                                    | Zero findings                                                                                                                      |
| Website, landing, docs, launch-video audits                                        | Zero findings in each separate dependency tree                                                                                     |
| Website build, types, lint, generated content checks                               | Passed                                                                                                                             |
| Docs browser suite                                                                 | 6 passed across desktop, 390 px, and 320 px                                                                                        |
| Landing browser suite                                                              | 91 passed; 1 existing WebKit native-clipboard test skipped                                                                         |
| Artwork unit suite                                                                 | 22 passed                                                                                                                          |
| Launch-video type check                                                            | Passed for the committed compositions at `b442b09`                                                                                 |
| Deployment build dry run                                                           | Passed; no infrastructure changes applied                                                                                          |
| State/Cloudflare/browser benchmarks, application browser suite, visual comparisons | In progress                                                                                                                        |
| GitHub workflows                                                                   | Pending this branch's push                                                                                                         |

The WebKit clipboard skip does not prove native clipboard access on Safari. Fallback, rejection, retry, focus, and interruption tests pass. Benchmark results validate expected outcomes; they are not a cross-environment performance comparison.

Local `cf dev` reports a missing legacy `ADMIN_TOKEN` binding and disabled optional CIMD discovery. The server starts and authorization tests pass. The fresh setup provisions the supported draft-only MCP credential; it does not create an owner admin token. No auth policy was changed in this batch.

## Dependency rationale

The fixes target the reported vulnerable transitive versions rather than forcing unrelated major downgrades. `cross-spawn@7.1.0` patches Windows command argument injection; `ws@8.23.1` patches peer-triggered pong-buffer memory exhaustion. The tsup-specific esbuild override uses the version already exercised by the application's bundler. Package builds and isolated consumption test compatibility.

These are dependency findings, not evidence of a remotely exploitable Worker. Re-audit final artifacts after any dependency, package-name, or workspace changes. Sources: [cross-spawn advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), [ws advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr), [esbuild advisory](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr).

## Decisions still needed

1. Public package and command names. Recommendation: use Podstead names before the first public installation. Registry absence does not establish npm namespace ownership.
2. Initial installation scope. Recommendation: fresh installations plus assisted podcast migration, with legacy infrastructure adoption experimental until rehearsed.
3. Final campaign video selection remains with the design review. The primary checkout now contains a new geometric launch cut and wordmark loop; those uncommitted compositions require reconciliation and renewed checks before a release source is frozen.

Next implementation is the standard local agent workspace: compatible CLI/MCP, SDK, UI kit, authoring dependencies, packaged guidance, checks, and preview. After that, qualify the final source, publish the chosen packages, deploy matching docs/application, and complete real-client, migration, backup/restore, and support rehearsals. None of those live launch gates is closed by this local batch.
