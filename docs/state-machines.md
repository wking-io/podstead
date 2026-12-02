# Workflow state machines

Workflow state lives in a named union. Events describe what happened; transition functions decide whether the event is legal. Rendering derives loading, busy and error indicators from that state. Request and operation identities prevent late responses from advancing newer work.

## Where to read

| Workflow                            | States / transition owner                                                                                                                                        |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Release and publisher               | [`packages/core/src/release-machine.ts`](../packages/core/src/release-machine.ts), executed by [`src/release-service.ts`](../src/release-service.ts)             |
| Server upload                       | [`src/transfer-state.ts`](../src/transfer-state.ts), persisted by [`src/podcast.ts`](../src/podcast.ts), executed by [`src/operations.ts`](../src/operations.ts) |
| SDK upload                          | `UploadState` in [`packages/sdk/src/index.ts`](../packages/sdk/src/index.ts)                                                                                     |
| Task command and follow-up          | [`packages/ui/src/task-action-state.ts`](../packages/ui/src/task-action-state.ts)                                                                                |
| Content and distribution loading    | [`packages/ui/src/task-load-state.ts`](../packages/ui/src/task-load-state.ts)                                                                                    |
| Selected-file recovery              | [`packages/ui/src/upload-attempt.ts`](../packages/ui/src/upload-attempt.ts)                                                                                      |
| Inline host connection              | [`apps/task-ui/src/host-state.ts`](../apps/task-ui/src/host-state.ts)                                                                                            |
| Directory provider request          | [`src/distribution-state.ts`](../src/distribution-state.ts)                                                                                                      |
| Legacy reconciliation               | `not-required`, `blocked` and `reconciled` in [`src/migration.ts`](../src/migration.ts)                                                                          |
| Podcast creation                    | `creationState`, `claimCreate` and `completeCreate` in [`src/podcast.ts`](../src/podcast.ts)                                                                     |
| Grant and consent                   | [`src/grants.ts`](../src/grants.ts), [`src/consent-state.ts`](../src/consent-state.ts), executed by [`src/oauth.ts`](../src/oauth.ts)                            |
| Installer journal                   | [`scripts/installation-state.mjs`](../scripts/installation-state.mjs)                                                                                            |
| CLI deployment and health           | [`packages/cli/src/install.ts`](../packages/cli/src/install.ts), [`health.ts`](../packages/cli/src/health.ts)                                                    |
| Legacy agent upload                 | [`scripts/upload-state.mjs`](../scripts/upload-state.mjs)                                                                                                        |
| Legacy studio navigation and writes | [`public/studio-state.js`](../public/studio-state.js), used by [`app.js`](../public/app.js)                                                                      |
| Artwork loading and export          | [`sites/podstead/src/lifecycle.ts`](../sites/podstead/src/lifecycle.ts)                                                                                          |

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

`prepared` cannot contain authorization or a publication snapshot. `scheduled` requires an episode revision and a time. `publishing` requires a frozen manifest and an attempt count. `completed` requires a completion timestamp. The storage adapter validates these combinations when reading and writing.

An accepted schedule retains its authority after credential revocation. Cancellation cannot roll back an active publication. Publisher planning distinguishes no work, a future wake and due work; acceptance and alarm execution have their own coordination states.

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

The compatibility `state` field remains `uploading`, `completed` or `aborted`. The persisted `activity` field distinguishes in-flight work; it is not exposed in public responses. Old records without an activity remain readable. A two-minute claim expiry permits recovery after a lost request or object eviction.

The SDK advances through `sending → completing → completed`. It can only finish after every part has a checked receipt. UI file selection separately advances through `idle → uploading → idle/retryable/restart-required`. A retryable conflict preserves the upload key; a terminal conflict or different file starts a new attempt.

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
- **Grants:** `active → expired/revoked`; revocation cannot reactivate an expired credential. Authorization evaluates the current lifecycle.
- **Consent:** `reviewing → approved → granted → redirected`, or `reviewing → denied`. The OAuth provider continues to own one-use consent and token protocol state.
- **Installation:** `pending/interrupted → running → complete/interrupted`. The saved journal preserves compatibility with existing installations; illegal journal transitions fail before mutation.
- **Artwork:** wordmark loading, font loading and export each have independent states. A late wordmark response cannot replace a newer source.

## Performance

[Performance benchmarks](performance.md) cover the lifecycle states above, including failure, retry, stale-response and terminal paths. The typed benchmark maps require every state in each union. Browser and local Worker workloads measure the work around those transitions. [Cloudflare storage benchmarks](cloudflare-performance.md) verify that terminal release history does not inflate active-work reads, that episode pages read the pending queue once, and that publication loads only the frozen episode revisions included by the feed limit. They also measure persisted retries and index build, replacement and reopening costs.

## Rules for changes

Add a state when it changes which events or data are legal. Keep the state-specific data with its discriminator; avoid an independent `busy` flag beside optional results and errors. Keep transitions with the module that owns the workflow. Persist recovery information before irreversible effects and validate it when loading.

Test rejected transitions, terminal-state replay, stale callbacks, interruptions and recovery through the same interfaces callers use. State diagrams are a reading aid; transition code and regression tests are the enforcement. Derived display values, normal form fields, caches and simple CRUD records do not need additional machines.

## Landing sketch playback

[`sites/landing/src/sketch-preview.ts`](../sites/landing/src/sketch-preview.ts) owns an `empty` → `building` → `ready` frame cache for each drawing. The reaper, sink and cloud share drawing and boil settings, with independent cached frames. Each animation frame prepares one deterministic drawing: three masks for reaper/cloud and twelve water poses for the sink, with the sink body advancing its three boil passes every two water frames. Editing drawing settings cancels pending preparation and replaces the cache; speed and play/pause changes reuse it. The original drawing is always frame zero and remains available for still PNG export.

Playback is derived from the saved Line boil preference, amount, document visibility and reduced-motion preference. Hidden pages, disabled motion and reduced-motion preferences cancel playback; returning resumes the current cache. A partial cache resumes preparation without advancing a superseded drawing. The browser owns playback of the discrete masks; no renderer or persistence write runs on each animation tick.

`sites/landing/test/boil.spec.ts` covers repeatable frames, synchronized previews, cached speed changes, interruption/resume, reduced motion and superseded edits. The browser performance case is documented in [`bench/landing-sketch.md`](../bench/landing-sketch.md).

### Agent First artwork

`sites/landing/src/agent-preview.ts` owns `empty → pending → ready` drawing preparation. A new settings/boil-amount key replaces pending work; only the most recent settings are built on the next frame. Head pose and eye gestures share a single scheduler. Three lettering passes are cached; resting head frames are cached by pose and ink. Theme changes recolor without rebuilding lettering. Reduced motion restores the resting pose and pauses all animation; page suspension cancels animation and wake timers, then resumes with a fresh eye schedule.

`sites/landing/test/agent.spec.ts` covers placement, transparency, theme ink, settings replacement, pointer tracking, autonomous blinking, motion preference changes and page suspension. The landing-sketch benchmark includes the agent while measuring the existing reaper/sink cache workload.

## Landing artwork arrangement

`sites/landing/src/layout-stage.ts` owns `idle → active → idle` pointer gestures. Active state contains the drawing, pointer ID, operation, starting placement and pointer origin. Move/resize/rotate derive only from that snapshot; pointer-up commits the gesture to the draft, while Escape, pointer cancellation, lost capture, panel closure or viewport resize restore its start. Only the captured pointer may update a gesture. Desktop/mobile profiles remain independent, validated documents. Copying or closing the arrangement saves its settled draft in browser storage.

`layout-controls.ts` allows one clipboard request at a time and retains the exact exported snapshot through manual-copy fallback. If the draft changes during copying, the result identifies the older snapshot. Opening arrangement mode hides the panels and focuses its two-button Copy for agent/Close toolbar. Clipboard completion is matched to its request; closing invalidates the request so a late failure cannot reopen a dialog, even after starting another editing session. Reset restores the permanent defaults for only the active viewport profile. Browser-saved profiles merge over permanent defaults per breakpoint. `sites/landing/test/layout.spec.ts` exercises drag/resize/rotate, cancellation, repeated copy requests, validation, persistence and viewport separation. `bench/landing-layout.md` records the browser workload.

The cloud listener joins the reaper and sink's independent sketch frame caches and uses the same theme ink, live controls, reduced-motion and suspension behavior.

### Reaper scythe action

`sites/landing/src/reaper-slash.ts` owns `empty → building → ready → playing → ready`. Building carries the exact settings key, partial sixteen-frame cache and a single pending hover intent. Hover, tap or keyboard activation starts one one-second swing; additional triggers while playing are ignored. The action overrides the idle boil mask and cancels itself on completion, revealing the current idle frame. Completion is matched to the active Animation identity.

A settings edit cancels the action and replaces its cache without replaying it. Reduced motion, page hiding and page suspension cancel active animation and pending hover intent. Resumption completes current preparation or restores ready state, never a cancelled action. `sites/landing/test/illustration-motion.spec.ts` covers replay, cancellation, stale completion, cached rendering, mobile placement and keyboard activation. Inkfield's `tests/landing-motion.test.js` checks fixed body/text geometry, moving water, weapon bounds and exact return to rest.
