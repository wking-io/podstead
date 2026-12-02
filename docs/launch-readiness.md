# Podstead launch readiness

- [ ] Complete the approved Effect v4 conversion of all non-UI workflows and rerun launch qualification. Application and operational workflows are converted and locally qualified; hosted CI requalification remains open. UI/animation and pure calculations retain native code. See [execution evidence](launch-execution.md#effect-architecture-conversion--in-progress).

Reviewed 1 December 2026, approximately 21:55 America/Chicago. This is a snapshot of the application, website, documentation, package artifacts, GitHub checks, and 16 related Codex/ChatGPT sessions. Three implementation sessions were still active. Their later changes need to be reconciled before closing items here.

**Assessment: the core product has substantial implementation and live-test evidence, but the intended public, packaged launch is not ready.** The largest gaps are the standard local workspace installer, release packaging, dependency advisories, failing checks, and bringing the deployed website and application into agreement with the release source.

The launch target is the application repository at `/Users/wking/Developer/podstead`. The separate `/Users/wking/Developer/r2cast` directory contains the Inkfield design workbench. The existing website can serve as a preview while these gates are closed.

## Execution progress

Remediation is on `codex/launch-readiness`, based on `b442b09`, in the isolated `podstead-launch-readiness` worktree. See [the execution record](launch-execution.md) for current results; the original review below remains a historical snapshot. Dependency fixes, runtime alignment, package metadata, CI coverage, onboarding, and the standard workspace are implemented. Both supported Node jobs and lint pass on fresh Linux CI at `6e5cd75`. Artwork preparation and landing animation failures keep G3 open; prepared frame assets now meet the local budget and await fresh Linux qualification. The user approved Podstead package/command names and fresh-install scope on 2 December and created the npm organization. CLI authentication is complete as `wking_io`, with npm confirming the organization owner role. Pre-release legacy upgrades are excluded. Published installation, deployed verification, and recovery remain open. New launch-video compositions in the primary checkout are not included in this batch.

## How to use this checklist

- **P0** must close before the intended public package launch.
- **P1** must close before the associated promise or launch asset is promoted. Conditional gates name that condition.
- **P2** is follow-up work, outside the initial launch promise.
- A checked box records the evidence stated beside it. Historical checks do not certify the current uncommitted tree.
- An unchecked box requires the stated result, even when much of its implementation already exists.

Suggested owners are roles, not assignments: **Engineering** owns application and packages; **Operations** owns installation and recovery; **Design** owns site and media; **Maintainer** owns scope, release, docs, and support. Close each release gate with a commit/version, result link, date, and owner.

## Release gates in priority order

| Gate                          | Priority                  | Owner                      | Required result                                                                                                                                                                               |
| ----------------------------- | ------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1 Standard local workspace   | P0                        | Engineering                | One supported setup installs compatible CLI/MCP, SDK, UI kit, authoring dependencies, guidance, checks, and a usable preview entry point. Prove a generated view works outside this checkout. |
| G2 Reproducible release       | P0                        | Maintainer                 | Reconcile active work, select one release commit, push it, pass its checks, and build packages/site/docs from that exact source.                                                              |
| G3 Passing checks             | P0                        | Engineering                | Resolve the feedback-version test failure, current lint findings, and CI benchmark dependency failure. Add missing migration and landing browser coverage to CI.                              |
| G4 Dependency advisories      | P0                        | Engineering                | Patch or document applicability and mitigation for the current critical/high findings; repeat audits and clean package consumption. Do not use a blind forced downgrade.                      |
| G5 Package distribution       | P0                        | Maintainer                 | Final names, consistent Node support, package READMEs/licenses, release automation, versioned artifacts, and a verified installation from the published channel.                              |
| G6 Docs and deployed behavior | P0                        | Engineering                | Deploy matching onboarding, workspace guide, operation reference, and application capabilities. Every copied setup instruction works.                                                         |
| G7 Real user workflow         | P0                        | Engineering and Operations | Fresh install on the supported Node version, real client connection, authorized upload/release/schedule, public feed/media checks, and usable UI fallback.                                    |
| G8 Recovery and support       | P0                        | Operations and Maintainer  | A rehearsed recoverable backup, upgrade procedure, incident owner, support path, and accurate limitations.                                                                                    |
| G9 Podcast migration          | P1, required when offered | Engineering and Operations | Prove external-feed migration; legacy installation adoption is excluded by the 2 December launch-scope decision.                                                                              |
| G10 Campaign assets           | P1, campaign launch       | Design and Maintainer      | Reviewed social image/video, Remotion exports, deployed metadata, working social previews, and supported cost claims.                                                                         |

## Current evidence

### Checks run during this review

These ran against a changing local tree based on `3a9652d538e9d8d8ab4d6951db65e0d0971fa3a7`, branch `feat/illustrated-landing-preview`, using Node **25.8.0**. That Node version does not satisfy the root's current `^24.22.0 || ^26.12.0` engine declaration. Repeat release qualification on the declared runtime after freezing the source.

| Check                                            | Observed result                         | Meaning                                                                                                                                                                                       |
| ------------------------------------------------ | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`                                  | Passed                                  | Application, task UI, infrastructure, test, and benchmark type checks passed.                                                                                                                 |
| `npm test`                                       | **99 passed, 1 failed**                 | `test/feedback.test.ts:162` expects `Design: 4`; `packages/ui/src/registry.ts` emits design version `5`.                                                                                      |
| `npm run test:migration`                         | **6 passed**                            | Local parser, snapshot, network, download, and MCP tests passed.                                                                                                                              |
| `npm run test:installer`                         | **60 passed**                           | Installer/helper/state tests passed; this is not a new live provisioning test.                                                                                                                |
| `npm run test:storage`                           | **2 passed**                            | SQLite migration and rollback fixtures passed.                                                                                                                                                |
| `npm run check:ui`                               | Passed                                  | Existing source guardrails passed.                                                                                                                                                            |
| `npm run lint`                                   | Failed twice during active edits        | First snapshot had 32 errors across retained drawing code and launch-video code. Later snapshot still failed, including newly added social-rendering files. Counts are moving.                |
| `npm pack --dry-run --json` for CLI, SDK, UI     | Artifact lists inspected                | All three lacked README and LICENSE files. CLI included the migration skill. No `.env`, `.dev.vars`, or installation-local filenames appeared in these lists; this is not a full secret scan. |
| Root `npm audit`                                 | 8 affected package entries              | 1 critical, 6 high, 1 low; several entries share the same transitive advisory.                                                                                                                |
| Root `npm audit --omit=dev`                      | 2 affected package entries              | Critical `cross-spawn`, high `ws`; runtime reachability still requires package-specific analysis.                                                                                             |
| Audits in `sites`, `sites/landing`, `sites/docs` | 5 high, 5 high, 0 findings respectively | Separate lockfiles require separate remediation and rechecks.                                                                                                                                 |

The affected root instances include `cross-spawn@7.0.6`, brought in by `@modelcontextprotocol/client@2.4.0`, and `ws@8.21.0` used by local tooling and Alchemy's optional peer resolution. The cross-spawn advisory concerns untrusted arguments reaching Windows batch commands; its existence does not prove a remotely exploitable Worker. The ws advisory concerns a malicious WebSocket peer exhausting memory. Verify the actual installed release packages and exposure, then update compatible versions. [cross-spawn advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), [ws advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr).

### GitHub and live endpoints

- [x] The application repository is public and [PR 1](https://github.com/wking-io/podstead/pull/1) exists as a draft. Its observed head was `8d859bb53ea4ff4a5380b5380cd2fc13b45e40ca`, behind the local favicon commit and uncommitted work.
- [x] The PR's [Website run](https://github.com/wking-io/podstead/actions/runs/46791895547) passed. The [Check run](https://github.com/wking-io/podstead/actions/runs/46791895786) failed: application checks and visual tests passed, but lint and browser benchmarks failed.
- [x] Repair the CI benchmark dependency setup. `bench/landing-sketch.spec.ts` failed to bundle because `@podstead/inkfield` could not resolve from `agent-preview.ts`, `reaper-slash.ts`, and `sketch-controls.ts`. The original benchmark job installed root dependencies only. The remediation installs/builds landing artwork, and GitHub now resolves and executes it. The artwork performance gate now passes at `9a3ad48`; Linux WebKit behavior remains under diagnosis. See the execution record.
- [x] HTTP checks returned 200 for the [website](https://podstead.wking.dev/), [docs](https://podstead.wking.dev/docs/), [agent index](https://podstead.wking.dev/llms.txt), [MCP discovery](https://r2cast-test.wking.dev/.well-known/oauth-protected-resource), and [test RSS](https://r2cast-media-test.wking.dev/shows/no-one-asked-us-test/feed.xml). RSS parsed with two GUID-bearing episodes; the first audio URL returned 200 to HEAD with `audio/mpeg`.
- [x] [Setup instructions](https://podstead.wking.dev/setup.md) returned Markdown with `noindex, nofollow` and `no-cache`. `/llm.txt` returned 301 to `/llms.txt`. The old trial-font URL returned 404.
- [ ] Deploy the current workspace documentation. `/docs/architecture/local-workspace/index.md` returned **404**, although the local onboarding guide links to it.
- [ ] Reconcile migration discovery. The live `/docs/operations.json` lacked `import_episode`, and live setup text still said there was no built-in whole-feed import command. The local importer and its docs now exist.
- [ ] Deploy the current favicon and social metadata. Live root HTML still referenced `/figma/p-fill.svg`; it had no `og:image` or `og:video`. Social asset work was active during review.

### Existing product evidence worth preserving

- [x] Effect contracts/core/SDK, shared operation policy, immutable working revisions, explicit releases, scoped grants, CLI, remote/local MCP, and Alchemy provisioning are implemented. [Implementation handoff](implementation-status.md), [architecture review](architecture-review.md).
- [x] Historical live testing covered two real MP3s, owner sign-in, OAuth/PKCE/refresh/revocation, private edits, upload recovery, publication, scheduling, cancellation, withdrawal, public ranges, and metadata export. The original source podcast was unchanged. [Live test record](live-test.md).
- [x] Seven focused Kumo views exist; the default deployment omits the permanent dashboard. Distribution has a tested typed recipe; edit/review/release recipes remain guidance. [Registry](../packages/ui/src/registry.ts), [verification guide](ui-verification.md).
- [x] State machines and adverse-workload benchmarks exist, including replay, cancellation, stale completions, active queues, and bounded publication reads. These local measurements do not establish production edge latency or Workers Free suitability. [State map](state-machines.md), [performance evidence](cloudflare-performance.md).
- [x] The external-feed importer now preserves source identity and dates in private drafts; its new tests passed locally. Production migration deployment and an end-to-end hosted migration remain open. [Migration guide](migration.md).

## Product scope and installation

Owner: Maintainer and Engineering. Supports G1, G5, G7.

- [ ] **P0 — Freeze the initial promise.** Describe an agent/CLI-first self-hosted podcast platform: finished media, chapters, private revisions, explicit publication/scheduling, optional task visuals, and guided distribution. Name supported Node versions, operating systems, and agent hosts.
- [x] **P0 — Implement the standard workspace.** `podstead workspace init` installs matching CLI/MCP, SDK, UI kit, React/Effect peers, authoring/build tools, guidance, checks, and loopback preview. Clean tarball installation and failure/retry pass. Published-channel installation remains G5. [Workspace requirements](../sites/docs/src/content/docs/architecture/local-workspace.mdx).
- [x] **P0 — Package guidance with the tools.** The UI package includes design/verification guides and exported checks. The workspace includes `AGENTS.md`, a task starter, registry access, and compatible check dependencies. These resolve in the clean consumer outside the repository.
- [ ] **P0 — Prove ad hoc composition from a clean install.** Connect, read real permissions/data, build a useful read-only comparison, preview it, build an authorized edit view, save successfully, close it, and confirm persisted data through the CLI. Keep credentials in the authorized transport. Local evidence now covers clean workspace creation, a private edit against the real local Worker, CLI confirmation after closing the view, and a newly authored comparison using persisted data. Representative agent-host and deployed-installation qualification remain open.
- [ ] **P0 — Test the setup journey from the landing button.** A fresh user pastes the copied prompt into a terminal-capable agent and reaches a working installation without undocumented manual assembly.
- [ ] **P0 — Verify prerequisites and errors.** Explain existing Cloudflare account, R2, zone/domain, Zero Trust organization, owner identity, and required provisioning permissions. Handle missing prerequisites without falsely reporting installation success.
- [ ] **P0 — Cover interruption and repeat setup.** Test authentication cancellation, failed DNS activation, expired credentials, interrupted install, repeated install, and safe rerun with retained Alchemy state.
- [ ] **P1 — Document phone/chat-only use.** Remote MCP and shipped views remain useful; initial provisioning and locally authored views require a suitable coding environment. Provide a practical handoff path.

The existing generation workflow is the local coding agent composing with the SDK/UI kit and its tools. Do not describe it as unimplemented. The remaining gap is packaging and integration. `open_view` selects registered views; it does not execute arbitrary generated source.

## Source, packages, and release automation

Owner: Engineering and Maintainer. Supports G2, G3, G5.

- [ ] **P0 — Reconcile every active workstream.** Include or deliberately defer the `cf` migration, external-feed migration, standard workspace guidance, Inkfield extraction, permanent landing layout, renderer lint refactor, favicon, social cards, and launch video. Review the large set of deletions and untracked replacements before staging.
- [ ] **P0 — Select one release source.** Commit all required source, configs, lockfiles, tests, skills, docs, and build scripts. Verify no local-only dependency or ignored source is needed. Record source commit, package versions, and deployed versions together.
- [x] **P0 — Finalize public package names and CLI command.** Approved 2 December: `@podstead/cli`, `@podstead/sdk`, `@podstead/ui`, and the `podstead` command. Imports, package metadata, CLI configuration names, and active docs use the selected names. The organization is created, and authenticated npm checks confirm `wking_io` is its owner. Publication remains pending. Deployed storage identities are unchanged.
- [x] **P0 — Align Node support.** Manifests, installer runtime validation, install docs, `.node-version`, and CI agree on `^24.22.0 || ^26.12.0`. Local checks and fresh Linux CI qualification pass on both lines at `9ec448e`; visual checks pass on macOS. Windows qualification jobs now cover both Node versions, packaged workspace installation/recovery, preview protections, and an MCP handshake/tool-call/shutdown rehearsal. Windows results, credential ACL checks, and real host setup remain pending; no operating system has been excluded by a product decision.
- [x] **P0 — Add package metadata and legal files.** CLI, SDK, and UI now include README, MIT LICENSE, description, repository/bugs links, and public-access configuration. The clean-consumer check verifies README/LICENSE inclusion in each actual tarball. Final names were approved 2 December.
- [ ] **P0 — Inspect the final tarballs.** Include declarations, stylesheet, Worker, task assets, installer, migration skill, and workspace resources. Exclude credentials, source media, trial fonts, caches, private state, test output, and unnecessary dependencies. Check executable permissions and import paths.
- [ ] **P0 — Test packed consumers.** Install into an empty directory without the repository or its `node_modules`; exercise CLI help/install planning/local MCP, SDK types and calls, UI CSS, registry, and generated-view preview.
- [ ] **P0 — Add a versioned release workflow.** Build/test/pack once, publish matching versions through a protected release path, retain artifacts and provenance, and publish release notes. Existing workflows only check code and the website.
- [ ] **P0 — Define upgrade and rollback behavior.** Pin compatible CLI/SDK/UI versions; avoid unreviewed upgrades on agent restart; preserve configuration and Alchemy state. Document rollback restrictions for the revision-based publisher.
- [ ] **P0 — Verify the actual distribution channel.** After release authorization and publication, install those exact registry versions from a clean machine, not local tarballs. Confirm package contents and onboarding instructions match.

## Automated and manual quality gates

Owner: Engineering. Supports G3 and G7.

- [x] **P0 — Resolve the feedback version regression.** Reconciled from `b442b09`; the test follows the registry version. All 100 Worker tests pass on Node 24.22.0 and 26.12.0, including feedback privacy and sanitization assertions.
- [ ] **P0 — Finish whole-repository lint.** Reconcile the renderer refactor with launch-video/social scripts arriving in parallel. Preserve the existing lint policy and visually verify equivalent artwork after refactoring.
- [x] **P0 — Repair fresh-CI benchmark setup.** GitHub at `9ec448e` installs/builds the landing runtime and successfully resolves the artwork benchmark. The artwork performance gate also passes at `9a3ad48`.
- [ ] **P0 — Fix the newly exposed Linux landing failures.** Artwork preparation passes the unchanged 2.5-second p95 budget at `9a3ad48` (1,279.1 ms). Prepared frame assets preserve every original pixel, and all Chromium cases pass. Ten Linux WebKit animation/lifecycle failures remain; see the [execution record](launch-execution.md).
- [x] **P0 — Add missing CI execution.** Workflows now run migration tests explicitly, the complete landing Chromium/WebKit suite, launch-video type checks, and dependency audits. Application checks run on both declared Node lines. GitHub execution is tracked separately from workflow implementation in the execution record.
- [ ] **P0 — Pass the frozen-source command matrix.** Use the commands below, record results on the supported Node runtime, and require all applicable GitHub jobs to succeed before merging/releasing.
- [ ] **P0 — Inspect current task views.** Cover 320 px, 390 px, desktop, light/dark, keyboard, focus, zoom, long content, loading, empty, read-only, invalid input, save failure, stale revision, expired session, and saved-with-warning. Preserve unsaved input through conflicts and follow-up failures.
- [ ] **P1 — Exercise assistive technology and a real phone.** Include screen-reader names/announcements, mobile keyboard visibility, touch audio playback, and inline-host focus/scroll behavior. Automated axe and screenshots are useful evidence, not complete acceptance.
- [ ] **P1 — Recheck performance on final artwork and representative catalog sizes.** Keep benchmark environments comparable and assert completed work. Measure cold load, cache reuse, hidden-tab behavior, animation CPU/memory, large uploads, and active publication queues.

Run from a disposable clean checkout with the declared Node version. Local setup is for that checkout; do not overwrite an operator's installation configuration.

```sh
npm ci
npm --prefix sites ci
npm --prefix sites/landing ci
npm --prefix sites/docs ci
npm run setup -- --local
npm run types
npm run build
npm run check
npm run lint
npm run format:check
npm run check:ui
npm test
npm run test:migration
npm run test:installer
npm run test:storage
npm run test:packages
npm run test:consumer
npm run dry-run
npx playwright install chromium webkit
npm run test:browser
npm run test:visual
npm run bench:all
npm --prefix sites/landing run test:artwork
npm --prefix sites/landing test
npm --prefix sites run build
npm --prefix sites run check
npm --prefix sites run test:browser
npm --prefix sites run check:deploy
```

Use the documented macOS visual-test environment for screenshot comparisons. Review differences before accepting references; do not update them simply to make a check pass.

## Authentication, security, and privacy

Owner: Engineering and Operations. Supports G4 and G7.

- [x] **P0 — Close dependency findings for each shipped surface.** At `9ec448e`, root full/production, website, landing, docs, committed launch-video, and clean installed CLI/SDK/UI audits report zero findings. Patched cross-spawn, ws, and the tsup esbuild instance; added CI audit gates. See the [execution record](launch-execution.md) for applicability and validation. Repeat after final workspace/package changes.
- [ ] **P0 — Verify production access after the `cf` changes.** Owner pages and consent stay behind Access; protocol bypass routes still enforce Worker authorization; local auth is restricted to loopback; production preview/`workers.dev` routes cannot bypass policy. [Access model](access.md).
- [ ] **P0 — Re-run the permission matrix.** Deny publish/schedule/withdraw/distribution mutations by default; prove explicit grants, wrong-show rejection, expiry, revocation, legacy-route restrictions, and unauthorized receipt replay. Show creation and grant management retain their separate policy.
- [ ] **P0 — Test OAuth with a real supported host.** Complete registration, consent, PKCE, refresh, reconnect, and revocation. Publishing stays unchecked by default. Record the host/version and the browser fallback where inline Apps are unavailable.
- [ ] **P0 — Verify private media and uploads.** Unauthorized/expired previews fail; permitted HEAD/ranges work; upload credentials cannot become owner credentials; local paths cannot escape the chosen upload root through traversal or symlinks.
- [ ] **P0 — Check imported content boundaries.** Treat feed text as data, safely render HTML/XML, reject unsafe download destinations and redirects, enforce file/response limits, and keep installation credentials out of external requests.
- [ ] **P0 — Scan release files and history.** Recheck secrets after the new migration/media work. Inspect source maps, generated bundles, tarballs, example configurations, and website assets as well as tracked source.
- [ ] **P1 — Verify feedback behavior with current auth.** Prepare a sanitized draft using a fresh owner session; check off/review/automatic settings and consent. Distinguish preparing a GitHub report from submitting it. Keep the retired receiver inaccessible. [Feedback policy](ui-feedback.md).
- [ ] **P1 — Review public endpoint abuse controls and log privacy.** Verify bounds on registration, requests, uploads, imports, and retries; define appropriate throttling or limits for the intended deployment. Avoid exposing tokens, private filenames, feed credentials, or unpublished content in logs/reports.

Workers configuration currently includes compatibility dates, `nodejs_compat`, and sampled observability. Confirm these against the actual deployed artifact and verify useful source-mapped errors. [Cloudflare production guidance](https://developers.cloudflare.com/workers/best-practices/).

## Publishing and media acceptance

Owner: Engineering. Supports G7.

- [ ] **P0 — Re-run the headless happy path on the release.** Create show/episode, upload artwork/audio, validate, prepare, explicitly authorize, publish, wait for `completed`, fetch RSS, and play the enclosure. Compare CLI, SDK, remote MCP, local MCP, and task-view results.
- [ ] **P0 — Prove draft isolation.** Change live title, notes, artwork, audio, and markers privately; verify the public feed is unchanged until the exact saved revisions are released.
- [ ] **P0 — Prove scheduling semantics.** Schedule revision N, save N+1, disconnect/revoke the credential, and confirm only the accepted revision releases. Test cancellation and the activation race; distinguish accepted jobs from permission for new commands.
- [ ] **P0 — Exercise publication recovery.** Interrupt around promotion, RSS/page writes, and manifest commit. Retry the same accepted generation; verify stable GUIDs/dates, no missing enclosures, no duplicate jobs, accurate `publishing`/`completed` status, and visible recovery advice.
- [ ] **P0 — Verify upload limits and recovery with realistic files.** MP3 and M4A, unsupported/malformed content, wrong byte counts, resumable multipart transfer, lost completion acknowledgement, abort, and stale completion. Measure memory for the declared maximum file size.
- [ ] **P0 — Check public delivery from outside the account.** Valid RSS/XML, metadata/explicit flags, show artwork, seasons/numbers/types, GUIDs, enclosure length/type, chapters, HTTPS, HEAD, Range/206, cache behavior, and playback in representative podcast players.
- [ ] **P0 — Verify corrections and withdrawal.** Audio replacement retains episode identity and invalidates stale markers; corrections remain private until released; withdrawal removes the item from RSS while retained public media URLs continue to work.
- [ ] **P1 — Cover catalog edge cases.** Empty show, first release, optional website off, external show-site link, feed limit boundaries, multiple shows, large archives, and timezone/daylight-saving scheduling behavior. Full decoding/transcoding is outside scope; state validation limits accurately.

## External podcast migration

Owner: Engineering and Operations. Supports G9. Migration from another podcast host remains in launch scope.

### Move a podcast from another host

- [x] Private import, source GUID/date preservation, immutable inspection snapshots, local downloads, comparison, redirect checking, and the `podstead-migrate` skill are present. [Supported formats and limits](migration.md).
- [ ] **P1 — Deploy and reconnect before offering migration.** Verify the released Worker exposes `import_episode`, the installed local MCP exposes inspection/download/verify/redirect tools, and restarting MCP picks up the new version.
- [ ] **P1 — Rehearse a complete import in an isolated show.** Preserve GUID and `isPermaLink`, original dates, enclosure identity mapping, show GUID, HTML notes, season/number/type, and artwork. Confirm repeated commands do not duplicate episodes and conflicting imports fail clearly.
- [ ] **P1 — Verify the whole archive.** Capture source evidence, confirm older episodes are not omitted, inspect every comparison/media page against a stable replacement snapshot, and resolve all preservation warnings. Check missing GUIDs, dynamic-ad size changes, duplicate source identities, redirects, and unsupported extensions.
- [ ] **P1 — Keep publication and cutover distinct.** Import remains private. Review the replacement before publishing, then separately authorize redirect/DNS/listing changes. Verify the old URL reaches the intended replacement without loops and cached media URLs remain usable.
- [ ] **P1 — Preserve directory continuity.** Update or claim existing listings; do not create duplicates. Define a cutover observation period and retention plan for the old host, feed redirect, and audio URLs using current provider guidance.
- [ ] **P1 — State limits before accepting a migration.** Current support is public RSS 2.0 up to 8 MiB, 1–1000 items, MP3/M4A, PNG/JPEG, and public IPv4-resolvable hosts. Verification does not prove decoded audio identity or artwork pixel equivalence. No automatic old-host changes are performed.

### Pre-release installation scope

- [x] **P0 — State the launch support boundary.** The user confirmed on 2 December that Podstead is unreleased and legacy development environments will be wiped. Legacy installation adoption and upgrade rehearsals are removed from launch scope. The installer rejects `adopt: true`; docs support fresh installation and external podcast migration. Any destructive reset still needs an identified resource set. No wipe is performed by the installer or this scope change.

Backup/restore and safe retries for new installations remain required under G8. Existing historical reconciliation code and evidence do not create a supported legacy upgrade promise.

## Operations, resilience, and support

Owner: Operations and Maintainer. Supports G8.

- [ ] **P0 — Rehearse a recoverable backup.** Capture consistent metadata plus both R2 buckets, Directory/grant state, OAuth KV, Alchemy state, installation config, and required secret recovery procedures. Check access, encryption, and off-machine copies. Metadata export alone is insufficient.
- [ ] **P0 — Restore into isolation and verify outcomes.** Prove feed identities, public media, private drafts, accepted schedules, permissions, and deployment state. Record recovery steps and achievable recovery time/data-loss targets. Automated full restore can remain deferred.
- [ ] **P0 — Establish upgrade/release ownership.** Use one deployment state owner and concurrency lock; inspect plans; retain last known-good artifacts; document stale-lock recovery. Keep app, website, and preview deployments separate.
- [ ] **P0 — Create an operational response path.** Name who handles failed releases, stuck alarms, unavailable feeds/media, failed uploads, expired auth, and failed installs. Provide actionable diagnostics and safe retry instructions.
- [ ] **P1 — Set monitoring and alert thresholds.** Public RSS/media availability, control-plane health, failed/stuck releases, alarm delay, upload failures, and storage/request growth. Verify at least one alert reaches the responsible person.
- [ ] **P1 — Validate costs on the intended plan.** Include retained originals plus public copies, old media retained after withdrawal/replacement, R2 operations, Workers/DO/KV, domain/account charges, and account-wide allowances. Test CPU/limits before promising Workers Free suitability. [Cost model](costs.md).
- [ ] **P1 — Define retention and capacity limits.** Incomplete multipart expiry exists; completed-media garbage collection and audit/receipt pruning do not. Document safe manual handling and growth expectations without deleting subscriber-visible assets.
- [ ] **P0 — Publish support and security-reporting routes.** Document supported versions/hosts, installation troubleshooting, diagnostics to include, private vulnerability reporting, known limitations, and response ownership. Feedback may use the user's GitHub connection or a reviewed issue-link fallback.

## Website, documentation, and launch media

Owner: Design and Maintainer. Supports G6 and G10.

- [ ] **P0 — Bring all setup instructions into agreement.** Update Node requirements in package manifests, repository install docs, and public install pages. Replace ambiguous “no import” statements with the actual local-MCP/CLI migration path and deployment status. Distinguish unsupported automatic whole-show orchestration from the new supported tools.
- [ ] **P0 — Publish the workspace guide and correct UI explanation.** The SDK/UI are required in the standard local install; chat remains the default; visuals may be read-only; the local agent composes new views; shipped `open_view` remains constrained. Retain the latest user correction in all docs.
- [ ] **P0 — Generate references from the release contracts.** Publish `import_episode`, current capability schemas, MCP/local-only distinctions, and correct CLI examples. Make every onboarding link return the intended content.
- [ ] **P0 — Deploy the combined website build.** Mount docs at `/docs/`, preserve search/Markdown/indexes, keep `/setup.md` unlisted but agent-discoverable, and retain no-cache/noindex behavior. This page is not authenticated and must never contain secrets.
- [ ] **P0 — Verify the public landing journey.** Copy the setup prompt with mouse, keyboard, touch, denied clipboard, and fallback; verify truthful copied/failed states and no popover. Test current-origin URLs and the five-second success reset.
- [ ] **P1 — Accept the final permanent design.** Original pink, approved desktop placement and independent mobile layout, four transparent drawings, consistent grain, line boil, robot movement, water, and rightward scythe slash. Old local-storage editor settings must not override it; public editor panels stay absent.
- [ ] **P1 — Verify motion and performance.** Reduced motion stays still, hidden pages stop work, returning does not replay stale actions, repeated activations are controlled, and phone rendering remains usable. Recheck final artwork after the lint refactor.
- [ ] **P1 — Deploy the approved favicon.** Verify the boxed P, original stroke thickness/alignment, small sizes, cache refresh, and actual page theme. Alternate palettes need renewed contrast review only if they are reintroduced publicly.
- [ ] **P1 — Finish the requested social image.** Landing design with surrounding sketches and no button; correct crop, legibility, safe margins, stable absolute URL, MIME type, and useful alt text.
- [ ] **P1 — Finish the requested social video.** Same composition with boil, robot-head movement, and running water. Verify the loop, encode, dimensions, public delivery, and fallback image. Test actual target-platform previews rather than assuming every service displays `og:video`.
- [ ] **P1 — Wire and test social metadata.** Canonical URL, Open Graph title/description/image/video fields as applicable, dimensions, alt text, and platform card metadata. Verify a fresh crawler sees the production asset after deployment.
- [ ] **P1 — Review both Remotion launch exports.** Landscape and portrait MP4s existed at review time; playback acceptance was still in progress. Check final timing, typography, clipping, audio/mix if used, end card, mobile readability, exact requested message, and reproducible rendering from committed source.
- [ ] **P1 — Substantiate launch cost language.** “Get Started For Free” and “hosting bill to nothing” need a clear, nearby account of prerequisites and usage limits. Do not imply free storage/compute for every account or workload. Keep the headline and supporting explanation aligned with verified deployment economics.
- [ ] **P1 — Check asset provenance and distribution rights.** Retain Space Grotesk's OFL and applicable third-party notices; keep the trial Die Grotesk font excluded; confirm any exported lettering, reference-derived artwork, music, and video assets are cleared for the intended distribution. Do not treat the MIT code license as covering every source asset.
- [ ] **P1 — Prepare announcement and release notes.** Link working install/docs/source/support pages, state supported features and migration limits, include reviewed media, and identify the tested release version. Review material before publishing it to launch channels.

## Launch rehearsal and first week

- [ ] **P0 — Freeze a release candidate and close G1–G8.** Assign owners and attach evidence; decide conditional G9 and campaign G10 scope explicitly.
- [ ] **P0 — Run a clean-user rehearsal.** New directory/machine, declared Node version, released packages, copied onboarding prompt, account setup, agent connection, one generated view, and a real authorized episode workflow.
- [ ] **P0 — Verify deployment identities.** Website/docs/app/package versions match the recorded source. Confirm public feeds and media remain accessible while the control plane is unavailable or being updated.
- [ ] **P0 — Confirm recovery before promotion.** Backups exist, restore rehearsal is recorded, monitoring/support ownership is active, and rollback limitations are understood.
- [ ] **P1 — Make the public launch decision.** Approve final artifacts and scope, publish the release/announcement through the intended channels, and verify links and download/install behavior immediately afterward.
- [ ] **P1 — Observe the first installations.** Track setup failures, host-connection failures, time to first successful episode, upload/release errors, documentation confusion, and resource growth using minimal diagnostic data.
- [ ] **P1 — Review within the first week.** Resolve launch regressions, document workarounds and patch versions, update compatibility evidence, and prioritize improvements from actual users.

## Work that should not silently expand this launch

The following remain P2 unless the launch promise changes: analytics, monetization, private subscriber feeds, editorial teams, transcripts, generic runtime UI DSLs, arbitrary server-hosted generated code, full dashboard/site builder, automated full restore, orphan deletion, audit pruning, and one-time release approval tokens. Audio recording, editing, and transcoding are outside the agreed product scope.

The standalone Inkfield workbench, palette exploration, elastic-type tool, and Blender Walkman studies are design assets/history, not additional required podcast products. Preserve useful source/provenance, but do not make unfinished exploration a hidden dependency of installation. A reusable multi-recipe UI expansion can follow launch; only Distribution currently carries the tested typed-recipe designation.

## Original acceptance matrix reconciliation

This maps the [24 original scenarios](agent-first-implementation-plan.md#13-acceptance-test-matrix) to launch evidence and the remaining gates. “Historical” refers to the implementation/live-test records, not a fresh certification of the current tree.

| Scenarios                                                     | Evidence and remaining work                                                                                                                                        |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A01 Fresh headless workflow                                   | Historical live pass; repeat from the packaged standard workspace under G1/G7.                                                                                     |
| A02–A03 Default permissions and explicit grants               | Historical live and automated coverage; recheck current release across scopes and transports.                                                                      |
| A04–A05 Private edits and revision pinning                    | Historical live pass; preserve during import/release changes and scheduling rehearsal.                                                                             |
| A06–A08 Conflicts, duplicate commands, mismatched idempotency | Automated coverage; current full Worker suite must pass and clean consumers must preserve typed failures.                                                          |
| A09–A11 Publication retry, cancellation, revocation           | Automated and historical live evidence; rerun failure boundaries on the release. Accepted schedules intentionally survive credential revocation.                   |
| A12 One-time approvals                                        | Deferred; do not advertise single-use approval tokens. Explicit scoped grants and release authorization are the supported path.                                    |
| A13 Upload recovery                                           | Historical live recovery pass; realistic maximum-size memory/load validation remains open.                                                                         |
| A14 Filesystem boundary                                       | Local package tests and new migration tests cover boundaries; repeat from installed packages.                                                                      |
| A15 Private previews                                          | Historical live ranges/revocation passed; verify current expiry, auth, and secret handling.                                                                        |
| A16 Markers                                                   | Historical invalid-marker/audio-replacement coverage; rerun current browser and publication paths.                                                                 |
| A17 Public delivery                                           | Fresh RSS parse/audio HEAD plus historical hash/range checks; final full media/player validation remains open.                                                     |
| A18 UI explicitness                                           | Dashboard removed; normal tools remain headless. Preserve optional visuals and verify the clean local authoring workflow.                                          |
| A19 Host compatibility                                        | Automated real AppBridge SDK evidence; named commercial host and actual phone acceptance remain open.                                                              |
| A20 Shared policy                                             | Implemented common contracts/core; run full transport/browser/package checks on the release.                                                                       |
| A21 Data migration                                            | SQLite fixtures passed freshly; external-feed import needs a hosted rehearsal. Pre-release legacy reconciliation is outside launch scope.                          |
| A22 Infrastructure adoption                                   | Removed from launch scope by the 2 December decision. Pre-release environments will be replaced; `adopt: true` is rejected.                                        |
| A23 Clean package consumer                                    | Current packed-consumer and local workspace/browser tests pass, including docs/licenses/guidance. Published-channel and real-host installation remain G1/G5 gates. |
| A24 No audio editing                                          | Preserved scope; review public copy and tool catalog for accidental unsupported promises.                                                                          |

## Session coverage

Active and archived histories were enumerated. Sixteen relevant accessible conversations were read across Codex and the ChatGPT project, including older turn/item pages. These contain 205 turn records, including inherited overlaps in forked sessions. No related archived conversations were found. The original Library document was represented by its repository plan and the architecture conversation; no claim is made that its separately hosted Library file was reopened.

| Session title                       | Reference                              | Launch relevance                                                                                                            |
| ----------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Create Self-Hosted Podcast Platform | `01a1e4cd-466d-7b43-ad73-8202df137c9e` | Original host, feed/media, distribution, and installation decisions.                                                        |
| Rethink App Architecture            | `6b073770-1320-83e8-a017-a67007e2c2bc` | MCP/CLI-first, Effect v4, Alchemy, Kumo, optional UI, no audio editing.                                                     |
| View Conversation Link              | `6b084d87-41c0-83ea-bd5e-7b716060fd31` | Early revisions/workspaces and historical environment blockers, now superseded.                                             |
| Generate project names              | `6b084d56-acbc-83e9-8bd7-5b260f1c91d3` | Naming exploration; current public brand is Podstead.                                                                       |
| Build linked plan                   | `01a218a9-2501-7cb1-a2c3-5bd92f4dddf0` | Core implementation, live tests, feedback, design rules, state/performance work, packaging corrections, active lint repair. |
| Build linked plan                   | `01a21a7d-fee4-7930-9f18-50674d412cad` | UI composition research and decision to retain Kumo/domain operations.                                                      |
| Find cf-podcast project access      | `01a2147d-80f2-7520-8c41-8ec7523b3cd2` | Located original history and explained project/folder split.                                                                |
| Explain Podcast Migration Process   | `01a234b7-a228-7b33-a2ef-6691e895017b` | Initial gap followed by local importer/skill implementation; no production migration deployment.                            |
| Build Podstead Interactive Landing  | `01a2247a-c931-7da0-8934-8281a517eaab` | Site, CTA, themes, favicon, and active social-image/video work.                                                             |
| Build Human-Drawn Art Framework     | `01a22fd0-d4ba-7920-8f65-509f2785f37c` | Drawing engine, reaper, texture, and retraced line boil.                                                                    |
| Build Human-Drawn Art Framework (2) | `01a232f8-c01f-7943-b0aa-b38bf7a06b3b` | Sink/cloud, permanent layout, `cf` migration, and active Remotion launch video.                                             |
| Build Human-Drawn Art Framework (3) | `01a232fd-6e19-7ea2-a6a4-5385309c8ea7` | Robot composition/motion, water, and scythe behavior.                                                                       |
| Add color combination previews      | `01a22e21-20da-73e0-a948-eaaf126935c6` | Palette and setup-button exploration; permanent Original theme supersedes public rotation.                                  |
| Create PODSTEAD Text Effect Tool    | `01a22052-b7ea-7682-9af1-621647eaa5f5` | Separate lettering study and export tool.                                                                                   |
| Model Walkman and Headphones        | `01a2288c-f13a-7882-89c6-4080cfa8f110` | Blender design studies; optional campaign source material.                                                                  |
| Model Walkman and Headphones        | `01a22972-acac-78b2-92f5-1a1318a16e34` | Related model refinements; separate from podcast runtime.                                                                   |

## Release decision record

Fill these fields when the gates are closed:

- Release owner and date: pending.
- Source commit and package versions: pending.
- Supported Node versions, operating systems, and agent hosts: pending final verification.
- Fresh install rehearsal: pending.
- Existing-installation adoption support: excluded for launch, approved 2 December; pre-release environments are disposable.
- External podcast migration support: local implementation; hosted rehearsal pending.
- CI, dependency review, and package evidence: pending passing release candidate.
- Website/docs/application deployment versions: pending reconciliation.
- Backup/restore and operational ownership: pending rehearsal record.
- Campaign media and cost-copy acceptance: pending.
- Go/no-go: **No-go for the intended packaged public launch at this review snapshot.**
