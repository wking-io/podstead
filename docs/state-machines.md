# Workflow state machines

Workflow state lives in a named union. Events describe what happened; transition functions decide whether the event is legal. Rendering derives loading, busy and error indicators from that state. Request and operation identities prevent late responses from advancing newer work.

## Where to read

| Workflow                         | States / transition owner                                                                                                                                        |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Release and publisher            | [`packages/core/src/release-machine.ts`](../packages/core/src/release-machine.ts), executed by [`src/release-service.ts`](../src/release-service.ts)             |
| Server upload                    | [`src/transfer-state.ts`](../src/transfer-state.ts), persisted by [`src/podcast.ts`](../src/podcast.ts), executed by [`src/operations.ts`](../src/operations.ts) |
| SDK upload                       | `UploadState` in [`packages/sdk/src/index.ts`](../packages/sdk/src/index.ts)                                                                                     |
| Task command and follow-up       | [`packages/ui/src/task-action-state.ts`](../packages/ui/src/task-action-state.ts)                                                                                |
| Content and distribution loading | [`packages/ui/src/task-load-state.ts`](../packages/ui/src/task-load-state.ts)                                                                                    |
| Selected-file recovery           | [`packages/ui/src/upload-attempt.ts`](../packages/ui/src/upload-attempt.ts)                                                                                      |
| Inline host connection           | [`apps/task-ui/src/host-state.ts`](../apps/task-ui/src/host-state.ts)                                                                                            |
| Directory provider request       | [`src/distribution-state.ts`](../src/distribution-state.ts)                                                                                                      |
| Podcast creation                 | `creationState`, `claimCreate` and `completeCreate` in [`src/podcast.ts`](../src/podcast.ts)                                                                     |
| Podcast restore                  | `restoreState`, `claimRestore` and `completeRestore` in [`src/directory.ts`](../src/directory.ts); `restoreTarget` in [`src/restore.ts`](../src/restore.ts)      |
| Grant and consent                | [`src/grants.ts`](../src/grants.ts), [`src/consent-state.ts`](../src/consent-state.ts), executed by [`src/oauth.ts`](../src/oauth.ts)                            |
| CLI deployment and health        | [`packages/installer/src/install.ts`](../packages/installer/src/install.ts), [`health.ts`](../packages/installer/src/health.ts)                                  |

## Releases

```mermaid
stateDiagram-v2
    [*] --> prepared
    prepared --> queued: publish
    prepared --> scheduled: schedule
    prepared --> cancelled: cancel
    queued --> cancelled: cancel
    scheduled --> cancelled: cancel
    queued --> publishing: activate
    scheduled --> publishing: due
    queued --> conflicted: base changed
    scheduled --> conflicted: base changed
    publishing --> publishing: retry same frozen generation
    publishing --> completed: public writes and manifest committed
```

`prepared` cannot contain authorization or a publication snapshot. `scheduled` requires an episode revision and a time. `publishing` requires a frozen manifest and an attempt count. `completed` requires a completion timestamp. Activation records `firstPublishedAt` in the frozen manifest once and keeps it afterwards; a manifest saved before this field existed takes its earliest released episode date, or the release time. The automatic copyright year uses it only when no episode is released. The storage adapter validates these combinations when reading and writing.

An accepted schedule retains its authority after credential revocation. Cancellation cannot roll back an active publication. Publisher planning distinguishes no work, a future wake and due work; acceptance and alarm execution have their own coordination states. Acceptance uses scoped cleanup, and concurrent alarms share an Effect Deferred. Interruption waits for an in-flight Cloudflare storage write to settle, up to its time limit, before releasing publisher ownership. A later alarm resumes the recorded frozen generation.

Every R2 call on the publication path has a time limit sized to its work (see [operations](operations.md#publication-and-permissions)). A timeout is an ordinary retryable `Storage` failure: the attempt records `publication-failed` with the step, the attempt number and the next try time, arms the alarm for that time, and releases publisher ownership. The next alarm takes the `publishing → publishing` retry with the same frozen generation. Media copies apply the limit to each chunk read and write, then to the final save, so a long copy that keeps moving is not stopped. The R2 binding cannot cancel a timed-out call, so a late write must be harmless: media and chapter keys are immutable, and feed and page writes carry `onlyIf.uploadedBefore` set to the attempt start, so a superseded write cannot replace a newer object. `test/releases.test.ts` covers a stalled read followed by a completed retry, a slow copy that completes, and a timed-out feed write that lands after a newer generation. No state or transition changed, so the benchmark catalog is unchanged.

## Uploads

```mermaid
stateDiagram-v2
    [*] --> uploading
    uploading --> writing: claim part
    writing --> uploading: receipt or failure
    uploading --> validating: claim completion
    validating --> uploading: invalid request
    validating --> completing: validated parts
    completing --> completing: uncertain result / retry
    completing --> completed: object validated
    completing --> aborted: invalid object
    uploading --> aborting: claim abort
    aborting --> aborting: uncertain result / retry
    aborting --> aborted: aborted
```

Each active operation has a persisted claim ID and expiry. A second request cannot interrupt an active claim. An expired part/validation claim can be replaced; its late callback cannot write a receipt. Once sealing or abortion starts, only that operation can be retried. A terminal upload cannot reopen. Repeated completion and abortion return their terminal result.

The public `state` field is `uploading`, `completed` or `aborted`. The persisted `activity` field distinguishes in-flight work; it is not exposed in public responses. An absent activity means no operation is in flight. A two-minute claim expiry permits recovery after a lost request or object eviction.

The SDK advances through `sending → completing → completed`. It can only finish after every part has a checked receipt. UI file selection separately advances through `idle → uploading → idle/retryable/restart-required`. A retryable conflict preserves the upload key; a terminal conflict or different file starts a new attempt. The uploading state carries the file name and latest progress; progress for another key is ignored. Task views derive the upload status, media summary, save action and readiness badge from this state.

## Task actions

```mermaid
stateDiagram-v2
    idle --> command: start
    command --> failed: command failed
    command --> complete: command succeeded
    command --> follow_up: command succeeded with follow-ups
    follow_up --> complete: all follow-ups succeeded
    follow_up --> recoverable: follow-up failed
    recoverable --> follow_up: retry unfinished follow-ups
    complete --> command: next action
    failed --> command: retry command
```

Only one command or follow-up sequence can run at once. Completion events must match the active request ID. Disposal makes subsequent events inert. A stored retry belongs to its recovery state, so an old retry button cannot rerun replaced work. Follow-up recovery never repeats a successful command.

Content loading uses `loading`, `missing`, `ready`, `failed` and `inactive`; distribution loading has the same states except `missing`. Both reject cancelled or superseded load responses. Saved responses advance the revision while preserving edits made during the request. Form fields and disclosure choices remain ordinary values.

## Other transitions

- **Directory requests:** `idle → requesting → idle`; expired requests become `retryable`. Owner saves deliberately supersede pending requests. Provider responses must match their original revision.
- **Creation:** `initializing → ready`, with idempotent replay of the ready result. A conflicting claim is an explicit result, not an optional error beside a nullable result.
- **Restore:** `claimed → registered` in `Directory`, and `empty → written` in the podcast Durable Object. The claim, keyed by slug and the SHA-256 of the backup, is saved before restoring the live tables. The show stays unlisted until registration, so nothing else can change its data. Data rows and the backup digest commit in one transaction. A re-run with the same backup resumes from any point: a written target finishes any outstanding public file writes, then records completion. Registration and its retries restore the publisher alarm from pending releases. A registered claim returns its saved result. A claim that holds no data can be replaced by a different backup. A written target refuses a different backup, and a registered or created show refuses any restore. A completion whose digest no longer matches the claim cannot register the show. Large archives are staged in consecutive chunks. Repeating an identical chunk is safe. A new upload replaces the previous staging area for that slug. Finalization checks the part count and SHA-256 before claiming the show. The CLI discards staging after completion or failure. `dryRun` reads the claim without saving one. `test/restore.test.ts` covers interruption after the claim and after the write, and refusal of an existing show; this is a persisted recovery workflow case rather than a browser timing benchmark.
- **Stored records:** saved documents and revisions are immutable, so a document keeps the shape it was written in. Reads upgrade it to the current shape before validation; nothing is written back. Show documents pass through the ordered steps in [`apps/worker/storage/stored-show.ts`](../apps/worker/storage/stored-show.ts) (`category` → `categories`, then copyright text → `copyrightNotice`) on every read path: the release store, restore and saved command replies. A retried `save_podcast` or `create_podcast` returns its saved show (and released show) upgraded the same way; other saved replies hold no show documents. Episode and manifest changes so far only add fields with decoding defaults, so they need no step. `test/stored-show.test.ts` covers each step, the feed rendered from old revisions and old saved replies; `test/restore.test.ts` restores a backup in the old shape.
- **Grants:** `active → expired/revoked`; revocation cannot reactivate an expired credential. Authorization evaluates the current lifecycle.
- **Consent:** `reviewing → approved → granted → redirected`, or `reviewing → denied`. The OAuth provider continues to own one-use consent and token protocol state.

## Performance

[Performance benchmarks](performance.md) cover the lifecycle states above, including failure, retry, stale-response and terminal paths. The typed benchmark maps require every state in each union. Browser and local Worker workloads measure the work around those transitions. [Cloudflare storage benchmarks](cloudflare-performance.md) verify that terminal release history does not inflate active-work reads, that episode pages read the pending queue once, and that publication loads only the frozen episode revisions included by the feed limit. They also measure persisted retries and index build and reopening costs.

## Rules for changes

Add a state when it changes which events or data are legal. Keep the state-specific data with its discriminator; avoid an independent `busy` flag beside optional results and errors. Keep transitions with the module that owns the workflow. Persist recovery information before irreversible effects and validate it when loading.

Test rejected transitions, terminal-state replay, stale callbacks, interruptions and recovery through the same interfaces callers use. State diagrams are a reading aid; transition code and regression tests are the enforcement. Derived display values, normal form fields, caches and simple CRUD records do not need additional machines.

## Landing sketch playback

`sites/landing/src/artwork-playback.ts` initializes all four illustrations from the permanent recipe. The public page does not mount editor panels or restore browser-saved theme, sketch or layout drafts.

`sites/landing/src/prepared-artwork.ts` owns `loading → prepared | fallback`. The build renders the fixed illustration, navigation and divider frames with Chromium, encodes their unchanged eight-bit alpha values as indexed PNGs, and writes a content-addressed asset manifest. `loading` waits for the page `load` event. The first-frame stills are inline previews in the HTML, so every frame, including frame 0, is fetched exactly once after that event. All images must decode before the prepared path is accepted. A failed decode selects the original renderer. The robot remains interactive and renders its changing head pose at runtime. `sites/landing/test/prepared-artwork.spec.ts` compares every generated pixel with the source renderer and covers loading, decode failure, early hover, and completion during suspension. Build and development commands require `npx playwright install chromium` first.

`sites/landing/src/sketch-preview.ts` owns `empty → building → ready` frame caches: three reaper/cloud masks and twelve sink poses. Playback uses the fixed boil recipe, document visibility and reduced-motion preference. Page suspension cancels playback; resumption reuses the current cache. The browser plays discrete masks without rerendering on each tick. `sites/landing/test/boil.spec.ts` checks fixed-rate loops, cache reuse and suspension in Chromium and WebKit. The production workload is documented in `bench/landing-sketch.md`.

### Agent First artwork

`sites/landing/src/agent-preview.ts` owns `empty → pending → ready` drawing preparation. Pointer tracking and autonomous eye gestures share a scheduler. Preparation starts one frame after the first paint. Until `ready`, the canvas shows the build-time resting-pose preview inlined in the HTML as a CSS mask; the first drawn frame removes it. Lettering and resting head frames are cached. Reduced motion restores the resting pose and suspends gestures; page suspension cancels drawing and timers. The bot and reaper now share `ink-texture.js`; the bot applies paper grain once to the completed head and lettering. Its source swatch is checked against the reaper renderer pixel for pixel.

`sites/landing/test/agent.spec.ts` covers placement, transparency, permanent ink, pointer tracking, blinking and suspension.

## Landing artwork placement

`sites/landing/src/landing-markup.ts` writes the approved desktop and mobile `defaultLayout` profiles into the HTML as CSS percentages and rotations inside a centered, uniformly scaled design frame. Desktop is strictly above 760px. There is no public edit/clipboard lifecycle. Old saved drafts cannot override the approved design. `sites/landing/test/layout.spec.ts` verifies geometry, the breakpoint and old-draft isolation. The previous design-editor modules remain unimported development sources.

### Reaper scythe action

`sites/landing/src/reaper-slash.ts` owns `empty → loading → building → ready → playing → ready`; direct rendering skips loading. Loading and building carry the exact settings key and a single pending hover intent. A prepared-frame completion must match the active loading object; superseded completions cannot change the new cache. Failed loading falls back to rendering. Building assembles the sixteen-frame cache. Hover, tap or keyboard activation starts one one-second swing; additional triggers while playing are ignored. The action overrides the idle boil mask and cancels itself on completion, revealing the current idle frame. Completion is matched to the active Animation identity.

A settings edit cancels the action and replaces its cache without replaying it. Reduced motion, page hiding and page suspension cancel active animation and pending hover intent. Resumption completes current preparation or restores ready state, never a cancelled action. `sites/landing/test/illustration-motion.spec.ts` covers replay, cancellation, cached rendering, mobile placement and keyboard activation. The scene paints one outlined slash with a background knockout, then the moving wrist, scythe and grip above stationary body and hat marks. `sites/landing/vendor/inkfield/test/landing-motion.test.js` checks fixed body/text geometry, moving water, weapon bounds and exact return to rest.

## Landing setup prompt

`sites/landing/src/button-copy.ts` owns `ready → copying → copied` or `failed`. Pointer hover and keyboard focus select the ready label without starting clipboard work. Repeated activation during copying is ignored. A failed Clipboard API request falls back to a temporary offscreen selection; failure of both methods leaves a retry label in the button. Only a matching request can complete. Page suspension invalidates pending requests and clears success timers; late completions cannot alter a resumed session. Success returns to ready after five seconds. `button-label.ts` clips upward label transitions, replaces interrupted transitions and honors reduced motion. The workload and browser cases are recorded in `bench/landing-prompt.md`.

Cloudflare development and website deployment now use `cf` with `cloudflare.config.ts`. Production installation uses the Alchemy workflow and a fresh v0.1 schema. Browser verification uses the `browser` config mode with disposable storage for each server run, so fixtures cannot retain an obsolete schema between runs. Explicit `PODSTEAD_STATE_DIR` overrides remain available; benchmarks supply a temporary state directory. Normal development retains `.cloudflare/state/`.

## External podcast imports

External imports reuse the private revision and release workflows; there is no independently mutable migration status flag. `import_episode` is an atomic private write with durable command receipts and a GUID-derived episode ID. Identical replay returns the existing episode; changed content conflicts. Its validated `importedSource` survives edits and revision persistence. Release activation takes the original publication date from the frozen imported episode revision. Once activated, retries keep the frozen manifest and cannot reset historical dates. A locked source needs `source.lock.confirmedOwner` matching its owner email; the check runs before the write, so a refused import changes nothing. The local owner confirmation is a write-once file per snapshot, not a state.

Local feed snapshots are immutable and content-addressed. Partial downloads use exclusive temporary files and are never exposed as completed media; publication uses a non-overwriting file link, and repeated downloads must match their saved bytes. Uploads reuse the existing resumable transfer state machine. Verification is read-only and paginated: it reports observed comparison/media results, not a persisted assertion that subscribers migrated. `test/import-podcast.test.ts` and `test/feed-import.node.mjs` cover conflict, replay, correction, scope, publication and snapshot boundaries; the release benchmark includes activation of an imported episode.

## Collaborator membership

A membership is active until its expiry or explicit revocation. Revocation is terminal for that membership ID. Adding the same email after revocation creates a new ID and does not revive old delegated grants. Only the configured owner can manage memberships. Sign-in resolves the current membership; OAuth delegation verifies that the requested show/capability pairs are a subset of current access. Every delegated request rechecks its parent membership. `test/access.test.ts` covers scoped sign-in, forbidden operations, delegation, and revocation of commands, transfers and previews. This is a persisted authorization workflow case rather than a browser timing benchmark.

## Local agent workspace

`packages/cli/src/workspace.ts` owns preparation and dependency installation. `preparing` becomes `prepared` only after the template and matching package archives are written, or `preparation-failed` when inspection and a new directory are required. `prepared`, `install-failed`, `ready`, and an interrupted `installing` can enter `installing`; only a successful dependency installation and workspace check reach `ready`. A held lock rejects another installer before state or source changes. Effect interruption stops npm and its descendants, records `install-failed`, and removes the lock after the child closes. An uncatchable kill or machine failure can leave a lock for explicit process verification and removal. Preparation never overwrites an existing directory, and dependency retries never recopy authored source.

`test/workspace.node.mjs` covers forbidden transitions, retry, interrupted-state entry, lock exclusion, preview origin/host checks, credential file protection, and typed permission errors. `scripts/smoke-packages.mjs` exercises actual packed installation, check failure, retained source, retry, and browser bundling outside the checkout. The same consumer check also starts the packaged stdio MCP adapter, discovers tools, performs an authenticated operation against a fixture server, and verifies the child exits when the client closes; it is included in Windows qualification. These are workflow cases rather than CPU transition budgets: dependency downloads and package extraction dominate setup. The local preview has a bound, listening server or a startup error; process termination closes the ephemeral view, not saved server data.

## Effect resource ownership

Non-UI workflows compose Effect v4 internally. CLI process, Worker fetch/alarm/RPC, MCP, Vite middleware, Alchemy module, operational-script, and test entry points run the Effects. Synchronous SQL transactions remain atomic native integration boundaries. Owned contracts use Effect Schema. Native callback and Promise APIs remain at integration boundaries; rendering, animation, and pure calculations keep their native forms.

`test/effect-resources.node.mjs` verifies interruption after HTTP headers, during a streaming migration download, during an npm installation with descendant processes, and while a preview request is active. Cancellation aborts HTTP bodies, removes incomplete private download directories, retains authored workspace files and recovery state, and frees the preview listener. Preview request fibers close before the Vite server. These are resource-lifetime workflow cases; no new domain lifecycle states or CPU budgets are introduced. The suite runs in Linux and Windows qualification.

Worker resource cases in `test/http-body.test.ts`, `test/worker-resources.test.ts`, and `test/releases.test.ts` exercise interrupted readers and streamed uploads, failed upload-receipt storage, and publisher interruption while a storage write is pending. Multipart acquisition owns cleanup until a durable receipt exists; raced or failed preparations abort their unused upload. R2 media reads have scoped bodies. Storage writes without cancellation support settle before operation ownership is released.

Operational scripts use Effect for API pagination, retries, subprocesses, private temporary files, and backup publication. `test/operational-resources.node.mjs` verifies version-checked backup publication and removal of incomplete output. It runs alongside the local resource suite on both supported Node versions and in Windows qualification. The CLI MCP adapter cancels active request fibers at shutdown and closes local files in scopes.

## npm package release

The manual GitHub workflow moves through `validate`, reusable application/website checks, `prepare`, artifact download/verification, optional environment-approved `publish`, and `announce`. Preparation has no registry side effects. A complete immutable manifest is written only after all three tarballs and notes exist; an incomplete preparation cannot advance. The artifact ID binds the publication job to the same run's tested bytes and source commit.

Publication remains disabled unless the repository variable, main-branch source, final notes approval and environment approval permit it. Registry preflight classifies each package as missing, already identical or conflicting. Any conflict blocks all writes. Missing packages publish sequentially; rerunning failed jobs uses the retained artifact and skips identical versions. Only verified registry completion permits GitHub release creation. No rollback deletes a published version or moves a tag. `test/release-automation.node.ts` covers forbidden transitions, replay after partial publication, artifact mutation and interrupted registry reads. These operational transitions are exercised by that suite and the release workflow rather than a performance benchmark.

The landing GitHub and Docs icons and the Docs hover label reuse `sketch-preview.ts` with three prepared frames each. Visibility of the label derives from CSS hover/focus/touch capability; it has no additional lifecycle. The landing-artwork benchmark includes navigation frame decoding and playback readiness.

The footer divider reuses three prepared frames through `sketch-preview.ts`. Copyright lettering uses the same cache lifecycle but renders its three masks on page load from the browser year; it never rerenders on each boil tick. The landing-artwork benchmark includes footer preparation, suspension and cache reuse. There is no additional lifecycle.
