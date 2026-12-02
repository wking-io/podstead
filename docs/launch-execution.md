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

| Check                                                                              | Result                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Local setup, Cloudflare type generation, package/application build                 | Passed                                                                                                                                                                                                                                                                                                 |
| Root lint, application/test/benchmark types, UI source guardrails                  | Passed                                                                                                                                                                                                                                                                                                 |
| Worker suite                                                                       | 100 passed on Node 24.22.0 and 26.12.0                                                                                                                                                                                                                                                                 |
| Installer/helper suite                                                             | 60 original tests passed on Node 24; new runtime regression passed separately. All 61 passed on Node 26.                                                                                                                                                                                               |
| Migration suite                                                                    | 6 passed on both Node lines                                                                                                                                                                                                                                                                            |
| Storage and SDK boundary suites                                                    | 2 and 3 passed respectively                                                                                                                                                                                                                                                                            |
| Clean tarball consumer                                                             | Passed: package contents, isolated imports/types/browser bundle, SDK call, CLI/MCP assets, migration fixture, installer validation                                                                                                                                                                     |
| Consumer production dependency audit                                               | Zero findings; consumer has no repository overrides                                                                                                                                                                                                                                                    |
| Root full and production audits                                                    | Zero findings                                                                                                                                                                                                                                                                                          |
| Website, landing, docs, launch-video audits                                        | Zero findings in each separate dependency tree                                                                                                                                                                                                                                                         |
| Website build, types, lint, generated content checks                               | Passed                                                                                                                                                                                                                                                                                                 |
| Docs browser suite                                                                 | 6 passed across desktop, 390 px, and 320 px                                                                                                                                                                                                                                                            |
| Landing browser suite                                                              | 91 passed; 1 existing WebKit native-clipboard test skipped                                                                                                                                                                                                                                             |
| Artwork unit suite                                                                 | 22 passed                                                                                                                                                                                                                                                                                              |
| Launch-video type check                                                            | Passed for the committed compositions at `b442b09`                                                                                                                                                                                                                                                     |
| Deployment build dry run                                                           | Passed; no infrastructure changes applied                                                                                                                                                                                                                                                              |
| State/Cloudflare/browser benchmarks, application browser suite, visual comparisons | Passed: 180 state benchmarks, Cloudflare cases, 6 browser benchmarks, 45 application browser tests, 13 visual comparisons                                                                                                                                                                              |
| GitHub workflows                                                                   | At `9ec448e`: Node 24/26 checks, lint, and visual jobs passed. [Check](https://github.com/wking-io/podstead/actions/runs/46808977553) failed the landing artwork performance budget; [Website](https://github.com/wking-io/podstead/actions/runs/46808977611) failed 13 Linux landing animation cases. |

The WebKit clipboard skip does not prove native clipboard access on Safari. Fallback, rejection, retry, focus, and interruption tests pass. Benchmark results validate expected outcomes; they are not a cross-environment performance comparison.

Local `cf dev` reports a missing legacy `ADMIN_TOKEN` binding and disabled optional CIMD discovery. The server starts and authorization tests pass. The fresh setup provisions the supported draft-only MCP credential; it does not create an owner admin token. No auth policy was changed in this batch.

## Findings from fresh GitHub runners

The benchmark dependency repair is confirmed: the landing artwork now resolves and runs in CI. Five browser benchmarks pass; preparing all four drawings exceeds the unchanged 2.5-second ceiling. The Linux report records a 3,797.7 ms median and 3,887.2 ms p95. This is an actual gate failure, not a comparison against a laptop baseline. [Benchmark job](https://github.com/wking-io/podstead/actions/runs/46808977553/job/143214081209), [timing artifact](https://github.com/wking-io/podstead/actions/runs/46808977553/artifacts/15571010039).

The newly enabled full landing suite reports 78 passed, 13 failed, and one skipped on Linux. Failures cover blink observation, motion preference/resume behavior, scythe preparation, and interrupted hover, mostly in WebKit. The same suite passes locally. Keep browser coverage and assertions enabled while diagnosing scheduling, renderer cost, and runner concurrency. [Website job and traces](https://github.com/wking-io/podstead/actions/runs/46808977611/job/143214081176).

A local four-times CPU-throttled probe confirmed that preparing the actual artwork takes roughly 6.2–6.5 seconds; readiness polling accounts for little of that delay. Profiling points to rasterization, texturing, and canvas transfers. A CPU-canvas hint made no measurable difference. An experimental bounded cache of unchanged textured marks preserved all 34 PNG frames exactly and reduced isolated rendering/encoding from about 1,074 ms to 875 ms, but did not establish a Linux fix and added temporary memory cost. Both experiments were removed. No performance budget, drawing quality, animation frame count, or failing test was weakened.

The next technical work is to reproduce the Linux animation failures in isolation, separate runner contention from real lifecycle errors, and improve artwork preparation with same-environment before/after evidence and visual validation. G3 remains open. The naming/scope decisions and workspace implementation below form the second batch.

## Dependency rationale

The fixes target the reported vulnerable transitive versions rather than forcing unrelated major downgrades. `cross-spawn@7.1.0` patches Windows command argument injection; `ws@8.23.1` patches peer-triggered pong-buffer memory exhaustion. The tsup-specific esbuild override uses the version already exercised by the application's bundler. Package builds and isolated consumption test compatibility.

These are dependency findings, not evidence of a remotely exploitable Worker. Re-audit final artifacts after any dependency, package-name, or workspace changes. Sources: [cross-spawn advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), [ws advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr), [esbuild advisory](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr).

## Approved decisions, 2 December

The user approved `@podstead/cli`, `@podstead/sdk`, and `@podstead/ui`, with `podstead` as the command. Internal workspace imports, package metadata, CLI environment variables (`PODSTEAD_*`), connection-profile defaults, OAuth scope (`podstead`), visible task/sign-in/service/feed branding, and current documentation follow those names. Historical live-test evidence retains the names used during those tests. Existing deployed bucket, Worker, and Durable Object identities are not renamed.

The user confirmed that the application is unreleased and pre-release legacy installations will be wiped. Legacy adoption and upgrade qualification are removed from launch scope. The Alchemy installer no longer adopts existing Access applications or resources and rejects `adopt: true` before provisioning. Documentation describes fresh installation and retained state for retries. External podcast migration, backups, and recovery remain launch requirements. This batch performs no resource deletion.

The user created the `@podstead` npm organization on 2 December. Its [public organization page](https://www.npmjs.com/org/podstead) was verified and shows zero packages. CLI authentication completed on 2 December: `npm whoami` returns `wking_io`, and `npm org ls podstead --json` confirms the account is an organization owner. Namespace ownership and authenticated organization access are verified. Package publication remains pending.

## Standard workspace implementation

`podstead workspace init DIRECTORY` creates a new workspace with matching CLI/SDK/UI archives, React/Effect, TypeScript, PostCSS, Vite, a task starter, design guidance, and source checks. It installs dependencies and runs checks. `--skip-install` prepares files first; `workspace install` resumes dependencies/checks without replacing authored source. Persisted states distinguish preparation failure from install/check failure, and an exclusive lock prevents concurrent installation. An interrupted lock requires process verification before removal.

`workspace dev` starts a loopback-only preview. Browser SDK calls use the preview origin; the server forwards validated canonical JSON operations through the selected private connection. It rejects invalid origin/host/method/input, preserves typed server permission errors, blocks credential files and symlink aliases, and keeps environment credentials out of browser variables. Audio/artwork uploads remain CLI/MCP operations. A build validates authored source; static hosting still needs its own authenticated transport.

The packed-consumer check now runs actual bootstrap outside the repository, verifies refusal to overwrite a directory, triggers a source-check failure, retains the edited file, retries successfully, builds the consumer, checks packaged guidance and the CLI executable, and audits the full workspace dependency tree. The clean consumer and full workspace each report zero npm audit findings.

### Second-batch verification

- Root build, application/test/benchmark types, lint, UI rules, and all 180 state benchmarks pass. A second lint-fix/format pass leaves files unchanged. CI now builds the SDK/UI before linting the consuming template; an unbuilt-package probe reproduced that prerequisite.
- Node 24: 100 Worker tests, 61 installer/helper tests, 3 SDK boundary tests, 6 migration tests, 2 storage tests, and 3 new workspace/preview tests pass.
- Node 26: all 61 installer/helper tests and the 3 workspace/preview tests pass.
- All 46 application browser tests pass, including the clean local workspace rehearsal. That test installs outside the checkout, saves a private show revision against the actual local Worker, closes the view, confirms the saved value and absence of publication through the installed CLI, authors a comparison from persisted data, and type-checks/builds/previews it. Its empty and authored views have no detected axe violations and no page errors.
- Reviewed task branding and workspace renders at 320, 390, and 1280 pixels in light/dark modes. All 13 visual comparisons pass with reviewed references. Only the context label changes in eleven references. Two older show-setup references also contained an obsolete “Return to agent” control in standalone delivery; the refreshed references match the existing behavior that offers this control only with host result delivery. No layout styles or screenshot tolerances changed.
- Website/docs build, type, lint, generated-content checks, and all 6 docs browser tests pass. The application deployment dry run passes without applying infrastructure. Root, installed-consumer, and full-workspace dependency audits report zero findings.

The workspace tests are local qualification, not proof of npm publication, a hosted installation, or compatibility with every agent host.

### Fresh second-batch CI

At `6e5cd75`, both Node 24.22.0 and 26.12.0 jobs and lint pass on Linux, including the packaged workspace and application browser checks. The macOS visual job was cancelled before starting; local visual comparisons pass, but there is no fresh CI visual result for that commit. [Check run](https://github.com/wking-io/podstead/actions/runs/46898342327).

Artwork remains the technical blocker in that run: 4,171.9 ms median and 4,219.7 ms p95 against the unchanged 2,500 ms ceiling. The landing suite reports 76 passed, 15 failed, and one existing skip. Most failures involve heavy frame preparation interfering with animation observation. [Website run](https://github.com/wking-io/podstead/actions/runs/46898342265).

## Third batch: artwork preparation

The deterministic local reproduction measures all four actual drawings with four-times Chromium CPU throttling. Before this change it fails at 6,378.5 ms. A profile attributes most startup time to fixed-frame stroke preparation, texturing, rasterization, and PNG serialization.

The build now renders the existing 34 fixed frames once and writes content-addressed PNG masks. Indexed PNG encoding preserves every alpha value and reduces the generated set from 7.2 MiB to 3.2 MiB. No renderer geometry, resolution, ink texture, frame count, or animation timing changes. All 34 decoded images match the source renderer pixel for pixel in Chromium. The robot continues drawing interactive poses at runtime. A failed image decode uses the original renderer.

The production loader completes in 1,849.1 ms in the same local throttled reproduction, including local asset requests and decoding. This is not a measurement of mobile network download time. Existing static artwork remains available while animation assets load. The new lifecycle tests cover early hover, decode failure, and suspension during loading; late completion cannot resume a suspended page or replay a cancelled action. Chromium is installed before the artwork build in CI.

Local qualification passes the production artwork benchmark at 541.9 ms median / 567.5 ms p95; cache suspension/resumption is 0.05 ms p95. The complete landing suite passes 102 tests, with the existing WebKit native-clipboard skip and a Chromium-only source-pixel comparison. Website build/check and landing/benchmark type checks pass. Reviewed built-site renders at 320, 390, and 1512 pixels have no overflow or browser errors; light/dark system settings render identically under the approved permanent palette. Stale-completion tests pass in Chromium and WebKit: a superseded image preparation cannot replace the current slash cache.

Fresh Linux verification at `9a3ad48` passes the entire [Check workflow](https://github.com/wking-io/podstead/actions/runs/46912525711): Node 24/26, lint, macOS visual comparisons, and benchmarks. Linux artwork preparation measures 878.8 ms median / 1,279.1 ms p95 against the unchanged 2,500 ms limit; cached resumption is 0.06 ms p95. These results establish a passing gate on that runner, not a controlled percentage improvement over a different CPU.

The [Website workflow](https://github.com/wking-io/podstead/actions/runs/46912525824) still fails: 92 landing cases pass, 10 fail, and two are skipped. Every Chromium case passes; all remaining failures are WebKit cases involving animation readiness, reduced-motion resumption, blink observation, early hover, or page suspension. G3 remains open while those failures are isolated. No assertion, browser coverage, or timing budget was relaxed.

## Windows qualification in progress

The hosted application is not tied to a desktop operating system. Local qualification now includes Windows jobs on both supported Node versions. They build and install the actual packages, exercise workspace recovery and preview protections, and test a packaged MCP process with a real protocol client: initialize, discover tools, perform an authenticated operation against a local fixture server, close, and verify the process exited. This does not replace the real agent-host or hosted-installation rehearsals.

Workspace creation previously passed `npm.cmd` to Node's shell-free `execFile`, which cannot launch a Windows command script. The CLI and package scripts now use the patched `cross-spawn@7.1.0` dependency for npm invocation and argument escaping. Installer source paths use `fileURLToPath`. Upload containment rejects absolute relative-path results, including a different Windows drive. Local package, workspace, and stdio checks pass; Windows runner results remain pending. Windows credential ACL behavior and real agent-host setup remain qualification items, not verified support claims.

## Decisions still needed

Final campaign video selection remains with design review. The primary checkout contains a new geometric launch cut and wordmark loop; those uncommitted compositions require reconciliation and renewed checks before the release source is frozen.

After qualifying the workspace, publish the selected packages, deploy matching docs/application, and complete real-client, migration, backup/restore, and support rehearsals. Those live gates remain open. The remaining Linux WebKit animation failures recorded above also remain unresolved.
