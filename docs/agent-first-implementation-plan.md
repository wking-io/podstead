# R2cast: agent-first implementation plan

**Agent handoff · 26 November 2026 · Planning specification, not implemented functionality**

## 1. Mission and authority

Build the first working release of an MCP/CLI-first, self-hosted podcast platform. Users install it in their own Cloudflare account and manage their podcasts through an agent, a CLI, or the SDK. A UI appears only when requested for a task. Ship reusable podcast components built on Kumo so users or coding agents can also assemble their own interfaces.

This document consolidates the discussion and the inspected repository. It is intended to be sufficient context for another implementation agent. Paths are relative to the repository unless explicitly absolute. Suggested identifiers and command names are design targets, not existing APIs.

### Explicit user decisions — do not reinterpret

1. MCP and CLI are primary product interfaces. A dashboard must not be required for podcast operations.
2. Self-hosting in the user's Cloudflare account must be straightforward.
3. Build the **core and SDK in Effect v4**. Do not substitute Effect v3 or put a thin Effect wrapper around an otherwise unchanged Promise application and call the migration complete.
4. Use **Alchemy for infrastructure management**.
5. Build the reusable UI library on **Kumo**.
6. Agents **can publish when authorized**, but publishing is **disabled by default** for new agent connections. Do not preserve the current permanent agent prohibition.
7. **No audio editing product.** Support uploading, playback, replacing finished media, and timestamp markers. Do not add trimming, splicing, merging, mixing, mastering, normalization, effects, or an editing timeline. Do not add transcoding as part of this milestone.
8. Implement the focused first pass below and get it working end to end. The broader catalog is a roadmap, not permission to expand the milestone indefinitely.

### Recommended implementation defaults

The remaining choices in this document make the architecture concrete. They may be refined with a short ADR if platform constraints require it, provided the explicit decisions and acceptance criteria remain intact. Examples: package names, transport layout, table names, and authentication implementation details. Do not block on routine naming or module organization.

Keep the existing R2cast name while implementing. Branding is not part of this work.

## 2. Current repository and starting conditions

Known local checkout: `/Users/wking/Developer/r2cast`. The project is also called cf-podcast in conversation.

At the last inspection, Git reported **no commits on main**, with application files untracked and no configured remote. Treat the entire existing application as user work. Recheck before editing; do not use reset/clean or replace the checkout. This handoff adds a plan only; the requested implementation has not started.

| Location                                                         | Current responsibility                                                        | Target treatment                                                                               |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `src/model.ts`                                                   | Zod show, episode, and asset schemas; readiness helpers                       | Move canonical contracts to Effect Schema; retain temporary adapters only where needed         |
| `src/podcast.ts`                                                 | Directory and per-podcast SQLite Durable Objects, editing, publication alarms | Preserve storage identity; migrate to revision/release storage and Effect application services |
| `src/index.ts`                                                   | HTTP routing, admin authentication, uploads, static assets                    | Thin transport adapter over shared services                                                    |
| `src/mcp.ts`                                                     | Stateless remote MCP, currently draft-only                                    | Full authorized operation surface plus explicit UI opening                                     |
| `src/auth.ts`                                                    | Cloudflare Access human identity and a separate agent bearer secret           | Normalize actors and enforce scoped grants for all clients                                     |
| `src/uploads.ts`                                                 | Private multipart uploads and completion                                      | Preserve bounded binary streaming; add shared upload contracts/recovery                        |
| `src/render.ts`                                                  | RSS and basic public HTML generation                                          | Render authorized released revisions only                                                      |
| `src/distribution.ts`                                            | Readiness checks and provider-specific directory tracking                     | Retain capabilities without promising unsupported automation                                   |
| `scripts/mcp.mjs`                                                | Local stdio adapter and restricted-folder uploads                             | Move into distributable CLI using SDK/shared transport definitions                             |
| `scripts/cli.mjs`                                                | Internal Wrangler/config helper, not a product CLI                            | Replace provisioning responsibilities with Alchemy; implement an actual product CLI            |
| `scripts/setup.mjs`, `scripts/install.mjs`, `scripts/deploy.mjs` | Resumable custom provisioning and deployment                                  | Migrate resource ownership deliberately to Alchemy                                             |
| `public/`                                                        | Framework-free browser studio                                                 | Keep as compatibility client during migration; optional at completion                          |
| `test/` and `test/browser/`                                      | Cloudflare integration, installer, MCP, browser coverage                      | Preserve useful coverage and add new acceptance scenarios                                      |
| `docs/`                                                          | Existing architecture, installation, access, distribution, operations         | Update to describe actual shipped behavior and migration                                       |

### Infrastructure worth preserving

- One application Worker currently serves the admin API, MCP, uploads, and studio assets.
- `Directory` SQLite Durable Objects contain the podcast directory.
- One `Podcast` SQLite Durable Object, currently addressed by immutable slug, owns each show's data and publishing alarm.
- `PRIVATE` R2 stores drafts/uploads. `PUBLIC` R2 stores published audio, artwork, RSS, and generated HTML.
- Public feed and media requests go directly to the R2 custom domain; application availability is not on the normal listener path.
- Existing bindings are `DIRECTORY`, `PODCASTS`, `PRIVATE`, `PUBLIC`, and `ASSETS`. The existing DO migration is `v1` with SQLite classes `Directory` and `Podcast`.
- Preserve existing Worker/DO identities, object addressing, bucket keys, episode GUIDs, enclosure URLs, and feed URLs during migration.

### Current limitations that must not be mistaken for the target

The MCP key can read metadata and create drafts, but cannot create/configure shows, edit existing episodes, schedule, or publish. Publication is coupled to the current editable episode document. Human Access identity and agent credentials have different hardcoded privileges. There is no Effect core/SDK, Alchemy stack, Kumo component package, or MCP Apps task view yet.

### Environment blockers observed in this session

- `npm run check` passed before any application changes.
- Registry queries failed with `ENOTFOUND registry.npmjs.org`.
- Offline dependency resolution failed with `ENOTCACHED`; cached package names did not establish a usable offline installation.
- Cloudflare integration workers failed to start with `listen EPERM 127.0.0.1`. **No integration tests ran.**
- Wrangler's default log path was also unwritable; setting `WRANGLER_LOG_PATH` to a writable temporary file removed that secondary issue but not the socket restriction.
- Effect and Alchemy were not installed in this checkout.

Start by checking the new environment. These are historical observations, not assumptions about the receiving agent's permissions. Do not claim test success from a runner that never started. Do not work around access restrictions through unrelated tools.

## 3. First-pass scope

### Required capabilities

| Area           | First-pass deliverable                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Installation   | Alchemy stack, local development, deployment plan, resumable/reconcilable install, upgrade instructions                |
| Contracts/core | Effect v4 schemas, typed errors, services, authorization, working revisions, explicit releases                         |
| SDK            | Typed Effect operations usable from Node and browser adapters; transport injection; cancellation/error semantics       |
| CLI            | Connect, create/configure show, upload, create/edit/review episode, validate, publish, schedule/cancel, inspect status |
| MCP            | Remote and local stdio paths exposing the same authorized capabilities; binary transfer outside model context          |
| Publishing     | Agent opt-in permissions, stable identifiers, pinned revision releases, durable jobs and retries                       |
| Markers        | Save/read/edit ordered timestamp markers against an audio asset; no media modification                                 |
| Optional UI    | Kumo primitives and focused task views for setup of a show, drafting, review, release, schedule, and corrections       |
| Discovery      | Machine-readable backend capabilities and component/view registry                                                      |
| Compatibility  | Existing data preserved; legacy API/studio cannot bypass new publication semantics                                     |
| Distribution   | Retain existing readiness and directory tracking; expose existing supported operations consistently                    |

### Explicitly deferred

- General runtime-generated UI DSL or arbitrary code execution in a task renderer.
- Full dashboard redesign, bespoke permanent site builder, or an exhaustive UI catalog implementation.
- Advanced transcripts/speaker editing, automatic transcription, waveform generation, and production media processing.
- Advanced import/migration UI, automated full backup/restore, orphan deletion, analytics, paid/private feeds, advertising, live/video, social posting, or editorial team workflows.
- A new event-sourcing framework, full Effect Cluster adoption, D1/KV/Queues/Workflows merely for architectural symmetry.
- Publishing npm packages or deploying to a live account without a concrete reviewed release/deployment target.

Preserve existing backup/export and basic public listening functionality. Public pages should be optional for new installations; RSS and enclosure delivery remain essential. Existing page URLs must not disappear silently during upgrade. When no generated page is used, feed links must resolve to a configured external site or a documented valid fallback, never a missing generated page.

## 4. Architecture and dependency boundaries

```mermaid
flowchart TD
    Agent[Agent] --> MCP[MCP adapter]
    CLI[CLI] --> SDK[Effect SDK]
    View[Optional Kumo views] --> Bridge[Host bridge or SDK]
    Bridge --> MCP
    Bridge --> API[Typed HTTP adapter]
    SDK --> API
    MCP --> Core[Effect core services]
    API --> Core
    Core --> Store[Durable Object storage]
    Core --> Private[Private R2 uploads]
    Store --> Publisher[Durable release publisher]
    Publisher --> Public[Public R2 snapshots and media]
    Public --> Listener[Podcast clients]
```

Use a monorepo with clear module boundaries; internal packages need not all be published.

| Package/directory          | Owns                                                                                             | Must not own                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| `packages/contracts`       | Effect schemas, IDs, command/query definitions, outputs, error types, capability metadata        | Cloudflare bindings or React                     |
| `packages/core`            | Pure validation/transitions, Effect application services, authorization rules, persistence ports | HTTP/MCP formatting or UI                        |
| `packages/sdk`             | Typed Effect client, transport services, decoding, upload orchestration                          | Server database bindings or business-rule copies |
| `packages/cli`             | Terminal commands, connection profiles, stdio MCP, local-file access                             | Independent publication logic                    |
| `packages/ui`              | Kumo-based controlled components, connected adapters, task views, registry                       | Infrastructure or privileged secrets             |
| `apps/worker`              | Cloudflare adapters, HTTP/MCP endpoints, DO exports, publication runner                          | A second definition of the domain contract       |
| `apps/task-ui`             | Browser task-view entry and MCP Apps resource build                                              | Mandatory dashboard navigation                   |
| `infra` / `alchemy.run.ts` | Alchemy resource graph, installation/stage configuration, migration/adoption                     | Runtime application policy                       |

Retaining `src/` as the Worker entry during migration is acceptable. Choose a package manager once, document it, and maintain one lockfile. npm workspaces are a reasonable default from this checkout; don't introduce a package-manager migration without a concrete benefit.

### Effect v4 implementation requirements

- Verify actual Effect v4 and Alchemy compatibility using published metadata and installed declarations. Pin a working combination; don't assume an old beta example matches installed APIs.
- Define canonical validation with Effect Schema, shared across core, SDK, HTTP, and MCP adaptation.
- Use Effect services/layers for storage, assets, actor context, clock, IDs, and external transport. Keep domain decisions pure and testable.
- Expose expected domain failures in the typed error channel; distinguish validation, forbidden, not found, conflict, precondition, retryable storage failure, and transport failure.
- Run Effects at explicit boundaries: HTTP request, MCP call, CLI entry, DO request/alarm. Avoid scattered `runPromise` inside core services.
- Support interruption and resource cleanup for SDK calls and file transfer. Server-accepted durable releases must survive client disconnects.
- Use Effect HTTP/RPC facilities where they fit the verified v4 release. One schema-defined RPC or HTTP contract is sufficient; don't maintain independent REST and RPC implementations.
- Zod may remain temporarily for MCP SDK compatibility, but adapters must be generated/derived or tested against canonical Effect schemas. Eliminate silent schema drift.
- React receives a narrow adapter for running SDK Effects or calling the MCP host bridge. The core remains framework-independent.

## 5. Domain model and persistence

The essential model is **working content → authorized release → published snapshot**. An episode does not become a different entity when its media or title changes.

| Entity            | Required information and invariants                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Podcast           | Stable identity/address; working and released show revision references; creation metadata                                             |
| Show revision     | Immutable title, description, author/contact, language, category, explicit flag, show type, artwork, feed settings                    |
| Episode           | Stable ID and GUID, owning show, working revision reference, released revision reference, creation metadata                           |
| Episode revision  | Immutable metadata, audio asset reference, duration, episode/season number, type, explicit flag, markers; actor and timestamp         |
| Asset             | Stable key/ID, ownership, media type, bytes, validation state, private/public location, reference/provenance metadata                 |
| Upload session    | Owner/show, intended kind, multipart coordinates, completion state, recovery identifier                                               |
| Release           | ID, affected resources, exact revision references, expected published state, action fingerprint, actor/grant evidence, timing, status |
| Publication job   | Release ID, attempts, next attempt, progress/error, published snapshot generation; queryable after disconnect                         |
| Grant             | Principal, allowed shows, capabilities, expiry/revocation state; no plaintext bearer secret in normal query results                   |
| Validation report | Resource/revision, stable check IDs, severity, paths, human explanation, machine-readable remediation hints                           |
| Audit record      | Actor, source client, operation/resource, before/after revision references, release/job IDs, outcome, time                            |
| Marker            | Stable ID, finite nonnegative offset in seconds, title, optional safe URL; tied to the revision's audio asset                         |

Recommended storage additions within each show: immutable show/episode revision tables, releases, release jobs or equivalent durable state, audit records, and idempotency records. Keep resource ownership and grants in a suitable durable installation store, with show-local enforcement where appropriate. Reuse the Directory DO for installation metadata if it remains simple; do not route listener traffic through it.

### Revision rules

1. Draft edits never change the published feed, released artwork, chapter file, or generated page.
2. A publish/schedule command names exact revisions and an expected base revision/generation. No implicit “publish whatever is latest when the job runs.”
3. A scheduled episode keeps its authorized revision if later edits arrive.
4. A new correction produces another revision and release. GUID stays stable; changed media gets a new immutable URL.
5. Published content and scheduled content may coexist with a newer working revision. Represent these as independent facts, not a single `draft|published|scheduled` enum.
6. Restoring old content means creating a new working revision; it does not silently republish history.
7. Show-level changes are explicit release actions too. Agent edit permission cannot change a live show title, artwork, description, or feed limit indirectly.
8. Scheduled episode releases do not roll the entire show back to an old snapshot. At activation, merge their targeted changes into the current released manifest using the stored preconditions.
9. Default first-pass schedule behavior: one pending release per episode. Replacing/canceling it is explicit and revision-checked. Reject ambiguous conflicting releases rather than guessing.
10. Publishing the first episode requires valid released show metadata, or a combined immediate release that explicitly includes the initial show revision. Future episode schedules must not implicitly release unrelated show drafts.

### Markers and finished media

Markers annotate finished audio. Validate unique IDs, ordering, bounds when duration is known, safe URLs, and reasonable count/text limits. Keep them private with the working revision. Publish a versioned chapter JSON asset and RSS reference when released markers are present, if implementing chapter syndication in this pass; expose any unsupported export explicitly. Marker save/read and review are required even without export.

Replacing audio clears markers by default unless the caller explicitly revalidates and carries them forward. Do not silently assume timing is still correct. Record duration provenance: supplied, locally inspected, or verified. Reject mislabeled/invalid uploads using suitable byte-level validation where feasible; do not present declared metadata as codec verification.

No trim handles or edit commands. A range/time selection, if later added, can identify a note or playback location but must not alter media.

## 6. Permission and authentication model

All adapters produce a verified `ActorContext`. Core authorization checks the actor, show/resource, operation, current grants, and release preconditions. MCP annotations, button visibility, UI-only tools, and a client-supplied `confirmed: true` are not authorization.

Suggested capabilities:

| Capability           | Default agent grant          | Meaning                                                                                      |
| -------------------- | ---------------------------- | -------------------------------------------------------------------------------------------- |
| `podcasts:read`      | Yes, for assigned shows      | Read working/released metadata and status                                                    |
| `podcasts:create`    | Explicit at connection setup | Installation-level show creation; grant actor access to successfully created show            |
| `drafts:write`       | Yes, for assigned shows      | Show and episode working revisions, markers                                                  |
| `assets:upload`      | Yes, for assigned shows      | Private bounded uploads                                                                      |
| `assets:preview`     | Yes, for assigned shows      | Private media preview for authorized reviews                                                 |
| `releases:prepare`   | Yes                          | Validate and freeze a proposed release; no public effect                                     |
| `releases:publish`   | **No**                       | Immediate public release, including live corrections                                         |
| `releases:schedule`  | **No**                       | Authorize a future public release                                                            |
| `releases:cancel`    | **No**                       | Cancel a pending release; separate from publishing                                           |
| `releases:withdraw`  | **No**                       | Remove released content from future feed snapshots; deferred unless needed for compatibility |
| `distribution:write` | **No**                       | Mutate tracking or initiate an external supported action                                     |
| `grants:manage`      | **No**                       | Owner administrative capability; not self-grantable by agents                                |
| `assets:delete`      | **No**                       | Distinct future destructive capability; do not implement automatic deletion                  |

Default credentials must not gain installation-wide access automatically. Support per-show grants; a one-show credential cannot query, preview, upload to, or mutate another show. Legacy installation-wide draft credentials may be preserved only as an explicitly documented compatibility grant with publishing still disabled.

Owner authentication can continue to use Cloudflare Access. Remote MCP should gain standards-compatible OAuth for clients that cannot send bespoke Access service headers. Provision any authorization Worker/state needed through Alchemy. The local stdio CLI remains useful for file access and client compatibility. Verify the current OAuth/MCP library APIs rather than inventing the flow.

Scope grant and credential provisioning must also be available from an authenticated owner CLI. Browser sign-in/consent is acceptable; the studio is not required. Store credentials locally with restricted permissions or a supported credential store. Never print deployment secrets, private media URLs, or tokens in logs.

### Publication policy

- Persistent grants can allow unattended publish/schedule for selected shows. Do not add an unconditional human approval gate after such a grant.
- An optional one-time approval authorizes a specific release ID, revision set, and action. Bind it to the authenticated owner, enforce expiry, consume atomically, and retain replay/idempotency semantics. An agent cannot mint its own approval.
- A denied publishing operation returns a typed error and a useful next step; it must not publish through a legacy route instead.
- Record authority when a schedule is accepted. Recommended first-pass semantics: revoking an agent credential prevents new commands but does not silently cancel already-authorized schedules. Provide an explicit owner action to cancel pending releases and clearly document this behavior. One-time approval expiry limits acceptance, not the lifetime of an already accepted future schedule.
- If an installation supports stricter execution-time revocation, model it as an explicit policy with tests. Do not let incidental token expiry determine scheduling behavior.

Private preview views should call authenticated operations through the host bridge. For native audio playback that cannot attach headers, use a short-lived, asset-scoped signed preview URL or an authenticated same-origin browser endpoint. Do not expose permanent private R2 access. Configure CSP/CORS intentionally for the actual rendering host. A UI session must never increase the caller's authority.

## 7. Command/query contract and SDK

Define one operation registry containing schemas, typed output/error, required capability, side-effect category, idempotency policy, and documentation. Generate or derive HTTP/MCP/CLI adapters where practical. Avoid a generic untyped “execute arbitrary method” tool.

| Family       | First-pass operations                                                                        |
| ------------ | -------------------------------------------------------------------------------------------- |
| Discovery    | Installation/version info, enabled capabilities, describe operation, describe component/view |
| Podcasts     | List/get, create, save working metadata, get working/released revisions                      |
| Episodes     | List/get, create draft, update working revision, get revision/diff                           |
| Assets       | Prepare upload, transfer/complete/abort, get status, obtain authorized preview               |
| Markers      | Read/update marker collection as part of an episode revision                                 |
| Validation   | Validate show/episode/release; report missing requirements without side effects              |
| Releases     | Prepare, publish, schedule, cancel pending, get/list status, retry recoverable publication   |
| Grants       | Owner list/create/revoke; expose effective capabilities to the current actor                 |
| Distribution | Existing read/check/record operations; existing connector actions only where supported       |
| UI           | List/describe views and explicitly open a task with resource context                         |

Mutations carry a stable idempotency key where retries can duplicate work. Bind the key to actor, operation, scope, and input fingerprint; reuse with different input is a conflict. Specify retention long enough for upload/release recovery. Use optimistic revision checks for editing and scheduling. Check authorization before returning an idempotency hit so revocation does not reveal inaccessible data.

Results should distinguish saved draft, accepted job, scheduled release, completed public snapshot, and external directory listing. An accepted command is not proof that listeners can already see the change. Return stable resource IDs, revisions, job IDs, readiness issues, and optional task-view links. Use pagination consistently.

### SDK requirements

- Typed Effect methods for every core query/mutation, with inferred input/output/error types.
- Injectable transport, endpoint, and authentication; no mutable process-global connection.
- Node and browser entry points where capabilities differ. Keep filesystem dependencies out of browser bundles.
- Cancellation and bounded retry policies. Never blindly retry non-idempotent mutations.
- Byte streams/File/Blob interfaces for media; local paths handled by the Node adapter.
- A small Promise facade for conventional React/Node consumers is optional and derived from the Effect API.
- Public exports and built package contents verified from a packed tarball, not only workspace path aliases.

### CLI target examples (not existing commands)

```sh
podstead install --plan
podstead install
podstead connect https://podcast-control.example.com
podstead podcast create --slug my-show --title "My Show"
podstead podcast update my-show --file show.json
podstead episode create my-show --file episode.json
podstead upload my-show ./episode.mp3
podstead episode validate my-show EPISODE_ID
podstead release prepare my-show --episode EPISODE_ID --revision REVISION
podstead release publish RELEASE_ID
podstead release schedule RELEASE_ID --at 2026-12-04T09:00:00-06:00
podstead release get RELEASE_ID --wait
podstead release cancel RELEASE_ID
podstead view episode-review --show my-show --episode EPISODE_ID
podstead mcp --stdio
```

Finalize ergonomic command syntax during implementation. Support `--json`, noninteractive operation, useful exit statuses, and explicit timezone/offset handling. Stdout carries machine output; progress belongs on stderr. `--yes` may acknowledge a CLI prompt but cannot bypass server permissions. A denied publish should not open a browser automatically unless requested.

### MCP requirements

- Remote MCP is a thin server adapter; the CLI is not forced to speak MCP internally.
- Local stdio shares server operation descriptions/types and adds local-file upload orchestration.
- Preserve upload-root restrictions including symlink resolution; remote servers cannot read the user's disk.
- Never pass base64 audio through model arguments/results. Send bounded binary chunks separately.
- Persist enough upload progress to resume/recover interrupted operations; don't create duplicate drafts on repeated completion.
- Core tools return structured data and useful text. Ordinary get/edit/publish tools do not automatically display UI.
- Treat podcast titles/descriptions and imported content as data, not instructions to an agent.
- Tool lists may reflect grants, but authorization is rechecked on every call.

## 8. Release execution and public delivery

Keep per-show durable scheduling and public R2 snapshots. No cron scan across every podcast is required.

1. Decode input and authenticate actor; load and authorize the exact target revisions.
2. Validate metadata, asset ownership/completion, publication timing, and expected released state.
3. Persist an idempotent release/job and ensure an alarm is armed before work can be lost. Use transactions for metadata; do not hold a SQL transaction across network I/O.
4. On activation, apply only the targeted revision changes to the current released manifest. Check scheduling conflicts/preconditions in the show DO.
5. Promote referenced private assets idempotently. Public names are immutable. Include released artwork and marker/chapter files, not just audio.
6. Render the next feed/page snapshot exclusively from released references. A concurrent working edit must not enter this render.
7. Publish referenced assets before feed/page objects. Record a generation and reconcile failures around public writes.
8. Mark the job complete only after the required public snapshot writes succeed. Arm the next scheduled job or retry, then sleep.

Alarms and network operations can be repeated; assume at-least-once execution. External storage writes are outside the SQLite transaction. Multiple feed/page writes are not an atomic R2 transaction. Do not claim strong cross-object atomicity. Feed is the authoritative syndication artifact; preserve the old valid feed on failures where possible and reconcile a crash after a public write but before the DB acknowledgement.

Cancellation must have explicit race semantics: before activation it prevents publication; once publication has begun or completed, return its actual status rather than claiming a rollback. Retrying the same release must not duplicate entries or reset owner changes.

Keep existing GUIDs and audio URLs stable. Corrections to media get a new enclosure URL without changing GUID. Returning an item to draft/withdrawing it does not make its old public media private again. Published URLs and downloaded copies may remain accessible.

The public R2 path must continue to support HEAD and byte-range delivery. Keep draft previews non-cacheable and distinguish them from already-public assets. Do not delete private originals until their promotion and canonical location are durable; never use age-based deletion on legitimate draft media.

## 9. Kumo UI library and task delivery

Ship reusable source exports plus prebuilt task resources. A user requesting a standard view should not need to install React or compile a frontend on their computer.

### First-pass UI primitives

| Group              | Components                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------- |
| Identity/selection | PodcastPicker, EpisodePicker, AssetPicker, ResourceHeader, StatusBadge                      |
| Metadata           | ShowFields, EpisodeFields, ShowNotesEditor/Preview, ArtworkPicker/Preview                   |
| Media              | UploadControl, UploadProgress, AudioPlayer, MediaDetails                                    |
| Markers            | MarkerList, MarkerEditor, TimecodeField; clicking a marker seeks playback                   |
| Revisions          | WorkingLiveIndicator, RevisionSummary, RevisionDiff, ConflictNotice                         |
| Release            | ReadinessReport, ReleaseSummary, ScheduleField, TimezoneSelect, PublicationStatus           |
| Task layout        | TaskFrame, Section, ActionBar, Loading/Empty/Error states, ReturnToAgent action             |
| Access             | EffectivePermissionSummary, PermissionRequired state; owner grant controls can begin in CLI |

Use Kumo primitives and tokens rather than recreating basic controls. Rich-text editing and cropping may begin with deliberately limited implementations; preserve safe rendering and reliable save semantics. Plain-text show notes are acceptable if documented consistently across CLI, SDK, and preview. Do not imply an exact Apple/Spotify visual preview.

### First-pass combos

| View                  | Composition and required outcome                                               |
| --------------------- | ------------------------------------------------------------------------------ |
| Create/configure show | ShowFields + artwork + readiness + save working revision                       |
| Create episode        | EpisodeFields + upload/asset selection + save draft                            |
| Review episode        | AudioPlayer + metadata + markers + working/live comparison + readiness         |
| Publish release       | Frozen ReleaseSummary + validation + effective permission + publish/job status |
| Schedule release      | ReleaseSummary + date/time/timezone + explicit schedule/cancel/status          |
| Correct live episode  | Released/working diff + replacement media preview + new release                |

A dedicated dashboard is not a completion requirement. Existing studio functionality can remain available as an optional client while these views establish the new model.

### Rendering contract

Each view receives resource IDs, revision context, allowed actions, and a narrow operation client. Components can also be controlled directly with typed props and callbacks. Share coherent playback and selected-revision state within a view; do not make each component silently load a different revision.

An explicit `open_view` operation can target a bundled shell with a validated view ID, or a small set of typed open-view tools can reference separate resources. MCP Apps tools declare versioned `ui://` resources at registration, not arbitrary HTML URLs injected into ordinary results. Negotiate host capabilities and provide structured/text fallback.

Support:

1. MCP Apps rendering through the host bridge when supported.
2. Authenticated standalone task URLs when inline rendering is unavailable.
3. React imports through `@podstead/ui` for custom persistent applications.

Bundle Kumo/React/styles appropriately for each resource; no mandatory external CDN. Serve only allowed view IDs/modules. Private data is fetched under runtime authorization, not embedded into globally cacheable HTML templates. Host capabilities vary; feature-detect, and do not rely on host cookies or assume iframe storage survives.

Update model context with a compact result after a user action when supported. The saved result must remain retrievable through normal tools even if the host cannot send a follow-up message. Showing a view is never itself approval to publish.

### Machine-readable registry

Ship a versioned registry with component/view ID, purpose, props schema/types, examples, required queries/actions, backend capabilities, required permissions, supported states, sizing/accessibility notes, and API/UI compatibility. Distinguish installed, disabled, unavailable, and unauthorized features.

Expose searchable discovery rather than dumping every component into every model prompt. Component docs are not a replacement for actual runtime validation. Custom UI generation uses source components and documented recipes; executing arbitrary agent-generated code in the privileged task shell is out of scope.

## 10. Alchemy installation and infrastructure ownership

Alchemy must own the actual resource lifecycle, not just invoke the old provisioning script.

Inventory the required stack: application Worker, directory/show DO namespaces and migrations, public/private R2 buckets, upload lifecycle rule, media custom domain, control-plane domain/routing, static task resources, authentication/Access configuration, and any OAuth support resources. Keep optional resources/costs explicit. The application does not need model-provider credentials or a hosted LLM; it exposes tools to the user's agent.

### New installation

1. Preflight Node/Bun and package versions, account access, R2 prerequisites, domain availability, required token scopes, and local writable state.
2. Collect installation name, account, public media domain, control-plane domain, and owner identity.
3. Produce a reviewable Alchemy plan naming resources, state location, domains, and recurring-cost categories. Do not claim free hosting.
4. Apply the plan, record resource identities and installation version, and configure authentication.
5. Generate owner connection instructions and an agent grant with publishing disabled.
6. Verify API/MCP authentication, deployed version, bindings, public hostname, and a representative publication when an appropriate test target is authorized.

The installer can open sign-in/consent, but podcast workflows do not require a studio. Keep provisioning credentials out of Worker runtime bindings and agent configurations.

### Existing installation adoption

- Read the existing generated config and installation state without exposing secrets.
- Preserve bucket names, Worker identity, DO class/namespace identities, object names, migration history, and public hostname/key layout.
- Use verified Alchemy import/adoption support where available. If a provider cannot safely adopt a resource, add an explicit adapter/import step or stop that migration with a precise report. Never destroy/recreate a DO namespace to satisfy the new config.
- Compare a no-change adoption plan against the existing resource inventory. A plan that recreates storage is a failure.
- Move resource ownership once; avoid two competing deploy paths managing the same resources. Legacy wrappers may delegate to Alchemy during transition.
- Document Alchemy state backend, locking/concurrent-apply behavior, recovery, and backup. Secrets/state must be ignored by Git; encrypt or reference secrets as supported.
- Configure retention/deletion protection where supported. Routine upgrade and teardown must not silently delete user media or databases.

Local development should use the same bindings and schema model. Validate whether the chosen Alchemy release supports the existing DO classes directly before restructuring runtime exports. Do not assume moving files changes storage identity safely.

## 11. Migration strategy

### Data migration

Use explicit versioned, idempotent SQL migrations per DO. Do not rely on table creation alone to migrate an existing document model.

1. Export a consistent metadata snapshot and inventory referenced media; document the independent R2 backup requirement.
2. For existing shows/episodes, seed immutable working revisions from current documents.
3. Seed released references for existing published episodes; seed pinned pending releases for scheduled episodes. Retain GUIDs, original publication dates, and URLs.
4. Inspect pending publication state and current public snapshot. If saved documents differ from the public feed, do not claim historical snapshots that were never stored. Record the discrepancy and reconcile through a deliberate migration policy; do not silently publish previously private changes.
5. Preserve agent-upload-to-episode recovery mappings, public-asset promotion records, and distribution records.
6. Record migration completion transactionally and allow retry after partial migration at the installation level.
7. Keep rollback-compatible data until the migration is proven. A code rollback cannot reverse a destructive schema change; explicitly identify any rollback boundary.

### API/studio compatibility

Legacy reads can adapt the richer model. Legacy writes must call shared core services. If old status-changing writes cannot express an exact release, change the studio/API adapter to issue an explicit release command. Do not retain a direct legacy `saveEpisode` path that changes live content outside authorization.

Update any legacy `approvedAt`, status, or “saved” presentation so it does not conflate draft save, authorization, scheduled acceptance, and public availability. Keep public listening pages and directory tracking functioning while migrating admin routes.

## 12. Execution sequence and completion gates

Implement in small, reviewable increments. Use current repository instructions. Do not stop after writing scaffolding; each phase has a demonstrable outcome.

### Phase 0 — environment and baseline

- Recheck Git state, tool permissions, package registry access, localhost listeners, current tests, and installed toolchain.
- Read the current Effect v4, Alchemy, Kumo, and MCP Apps documentation; verify versions together and pin them.
- Capture baseline TypeScript, runtime, installer, and browser results. Report environment failures separately from assertion failures.
- Add package workspace/build configuration and documented scope. No live infrastructure mutations in this phase.

**Gate:** dependencies install reproducibly; test runners start; baseline behavior and any existing failures are recorded.

### Phase 1 — contracts, Effect core, revisions and policy

- Implement canonical schemas/services/error types and pure validators.
- Add versioned storage migration, working/released references, release records, audit, and idempotency.
- Add actor/grant authorization with publishing absent by default.
- Preserve current storage identities and existing data.

**Gate:** tests prove working edits cannot affect released data, pinned revisions survive later edits, stale writes conflict, and default agents cannot publish through any adapter.

### Phase 2 — durable publication and shared API

- Route all new and legacy mutations through core services.
- Implement immediate and scheduled publication, cancellation, recoverable job state, asset promotion, and released-only rendering.
- Add private media preview and marker validation.
- Preserve distribution behavior and exports.

**Gate:** local Cloudflare integration publishes valid RSS and audio, retries safely, and schedules/cancels exact revisions without leaking drafts.

### Phase 3 — SDK, CLI, MCP, and authentication

- Build Effect SDK with public entry points and injected transports.
- Implement product CLI and local upload adapter with recovery.
- Expose the same authorized operations remotely through MCP.
- Add scoped owner-managed credentials/grants, remote OAuth compatibility, and client capability discovery.

**Gate:** fresh local installation can create/configure a show, upload, save, authorize publishing, publish, and schedule from CLI/MCP with no studio. Default credentials are denied publication; explicitly granted credentials succeed.

### Phase 4 — optional Kumo views

- Implement the listed primitives, six task combos, and registry.
- Build standalone browser and MCP Apps delivery from shared view code.
- Add marker playback/editing, revision/readiness display, and permission/conflict states.

**Gate:** opening a specific review view works inline in a supported host or through browser fallback; standard operations remain fully functional with UI disabled.

### Phase 5 — Alchemy and distributable release

- Implement the actual stack, installation plan/apply, legacy adoption, upgrade/state documentation, and health checks.
- Package `podstead` CLI/stdio/deployment artifacts, `@podstead/sdk`, and `@podstead/ui`. Internal contracts/core can remain workspace packages if the public packages bundle/reference them correctly.
- Include compiled UI resources and assets in release artifacts; test installation from tarballs outside the monorepo.
- Use a dedicated test account/stage for an authorized deployment smoke test. If no such target is available, complete all local/plan checks and report live verification as pending.

**Gate:** a clean consumer environment can install and use the package without a source checkout; a reviewed Alchemy plan preserves existing storage or creates the correct fresh stack; documentation matches shipped behavior.

## 13. Acceptance-test matrix

| ID  | Scenario                      | Required evidence                                                                                                          |
| --- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| A01 | Fresh headless workflow       | CLI and MCP create/configure show, upload, create/edit draft, validate, publish after grant; feed and enclosure fetched    |
| A02 | Default agent permissions     | Publish and schedule denied; no public writes; legacy endpoints cannot bypass denial                                       |
| A03 | Explicit publishing grant     | Correct actor/show succeeds; another show and expired/revoked grant fail                                                   |
| A04 | Live-edit isolation           | Changing title, notes, artwork, audio, markers, or show settings remains private until release                             |
| A05 | Revision pinning              | Schedule revision N, save N+1, advance time: N is released, N+1 remains working                                            |
| A06 | Concurrent edits              | Stale expected revision returns typed conflict, no lost update                                                             |
| A07 | Duplicate commands            | Repeated upload completion, draft submission, publish, and schedule return original results without duplicates             |
| A08 | Idempotency mismatch          | Same key with different inputs is rejected; unauthorized replay reveals no data                                            |
| A09 | Publication crash/retry       | Fault injection before/after promotion and public writes; eventual correct feed; no missing enclosure references           |
| A10 | Schedule cancellation         | Cancellation before activation works; boundary race returns accurate status; unrelated releases are preserved              |
| A11 | Credential revocation         | New commands denied; queued releases follow documented policy; owner can cancel them explicitly                            |
| A12 | One-time approval, if enabled | Bound to exact release/action; expiry and reuse enforced; edited revisions cannot reuse approval                           |
| A13 | Upload recovery               | Interrupted transfer resumes/recovers; bounded memory; abort works; no model-visible binary payload                        |
| A14 | Filesystem boundary           | Local adapter rejects traversal and symlinks escaping configured upload root                                               |
| A15 | Private preview               | Authorized audio plays with ranges; unauthorized/expired access fails; secrets absent from template/logs                   |
| A16 | Markers                       | Invalid/out-of-range/duplicate markers rejected; asset replacement cannot silently retain stale timing                     |
| A17 | Public delivery               | RSS parses; GUID stable; enclosure metadata correct; HEAD and Range work; feed/page reflect released revisions             |
| A18 | UI explicitness               | Normal read/edit tools do not open views; explicit open returns requested task; no dashboard dependency                    |
| A19 | UI host compatibility         | Supported host bridge tested; unsupported host fallback usable; keyboard, narrow layout, error/conflict states work        |
| A20 | Shared policy                 | Same operation through SDK/CLI/MCP/UI yields equivalent data, permission decisions, and typed errors                       |
| A21 | Migration                     | Fixture with published/draft/scheduled episodes and distribution records migrates twice safely; IDs/URLs preserved         |
| A22 | Infrastructure adoption       | Plan retains storage identity and records state; no accidental bucket/DO replacement                                       |
| A23 | Clean package consumer        | Packed CLI/SDK/UI work outside repository; assets/types/exports included; browser bundle has no Node filesystem dependency |
| A24 | No-audio-editing boundary     | No editing/transcoding commands or controls; replacement and markers only                                                  |

Use pure/unit tests for transitions, policy, schemas, and SDK error decoding. Use Cloudflare integration tests for transactions, alarms, R2, and HTTP/MCP. Use browser tests for actual view behavior. Use installer tests and Alchemy planning/dry-run checks for infra. Do not call a deployment verified solely because a build succeeded.

Existing baseline commands: `npm run check`, `npm test`, `npm run test:installer`, `npm run dry-run`, `npm run test:browser`. Update scripts for the workspace and Alchemy while preserving equivalent coverage. Document new commands and run the relevant complete set before handoff.

## 14. Broader primitive and combo catalog — roadmap only

This inventory preserves the long-term direction without requiring every feature in the first pass. Add backend capabilities before advertising corresponding UI actions.

| Domain                     | Additional primitives                                                 | Later combos                                                                  |
| -------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Collections                | Saved filters, bulk selection/actions, episode cards, calendar groups | Batch upload, episode library, upcoming release planner                       |
| Media management           | Asset usage, original/rendition references if ever needed, comparison | Asset library, safe orphan review; still no audio editing                     |
| Transcript/chapters        | Transcript cue, speaker, search, chapter image/link                   | Transcript preparation/review, richer chapter builder                         |
| People                     | Person, role, credit, ordered attribution                             | Guest/host management, shared credits                                         |
| Distribution               | Destination capabilities, listing evidence, check history             | Launch distribution, diagnose/repair listings                                 |
| Import/migration           | Source feed, identity mapping, import job, redirect                   | Import show, move hosting, verify continuity                                  |
| Recovery                   | Backup artifact, integrity report, restore plan                       | Complete backup/restore; retain metadata export now                           |
| Operations                 | Diagnostics, resource usage, job history                              | Installation health and storage management                                    |
| Public presentation        | Show header, episode card, player, subscribe links, credits           | Custom public site, embed builder                                             |
| Analytics                  | Metric definition/source, observation, aggregate, comparison          | Performance review and episode comparison                                     |
| Private access             | Audience, subscriber, entitlement, feed credential                    | Invite listener and revoke access                                             |
| Membership                 | Offer, subscription, billing-provider reference                       | Configure membership and subscriber access                                    |
| Advertising                | Sponsor, creative, campaign, placement, delivery record               | Inventory/placement management; dynamic media processing is outside this plan |
| Promotion                  | Quote, supplied promotional asset, link, campaign                     | Promo kit and channel-specific drafts; no audio clip generation in core scope |
| Collaboration              | Assignment, comment, timed review note, request                       | Editorial review, guest review, handoff                                       |
| Automation                 | Trigger, condition, action, run, webhook delivery                     | Folder ingestion, release notifications                                       |
| Networks                   | Show collection, shared defaults, related-show reference              | Coordinate shows and cross-promotion                                          |
| Advanced RSS               | License, location, alternate enclosure, funding, related shows        | Enhanced metadata configuration                                               |
| Optional future video/live | Separate content/stream models                                        | Separate product decision; not an implied requirement                         |
| UI composition             | Saved view, layout recipe, component registry                         | Permanent custom workspace built by a coding agent                            |

Do not expand the first pass into analytics, monetization, media production, or a generic no-code builder. Small reusable components should cover many tasks; a component does not need its own backend table or MCP tool.

## 15. Final implementation handoff requirements

When implementation is complete, provide:

- Changed architecture and package map, with source links.
- Exact supported CLI commands and example headless workflow.
- How to connect a remote MCP client and local stdio client.
- How owners grant/revoke agent publish permissions and what revocation does to schedules.
- How to open a task view and consume the UI/SDK in a separate application.
- Alchemy installation/adoption/upgrade instructions, state recovery, and resource/cost summary.
- Migration evidence, compatibility boundaries, and rollback limitations.
- Tests actually run and their results; separate blocked tests and live deployment checks.
- Known limitations and deferred capabilities, without claiming the roadmap is implemented.

Never label the first pass complete if only package scaffolding exists, publishing still requires the old studio, draft edits can affect live content, infrastructure is still solely managed by the old scripts, or the public packages only work through monorepo aliases.

## 16. Reference material

These are starting points consulted during planning. Recheck current release documentation and installed type declarations at implementation time; do not pin dependencies from search snippets alone.

- [Effect documentation](https://effect.website/docs/) and [Effect v4 migration material](https://github.com/Effect-TS/effect/blob/main/MIGRATION.md)
- [Alchemy getting started](https://alchemy.run/getting-started/), [Workers](https://alchemy.run/cloudflare/compute/workers/), [Durable Objects](https://alchemy.run/cloudflare/compute/durable-objects/), and [Effect RPC](https://alchemy.run/cloudflare/apis/effect-rpc/)
- [Kumo installation](https://kumo-ui.com/installation/) and [component registry](https://kumo-ui.com/registry/)
- [MCP Apps overview](https://modelcontextprotocol.io/extensions/apps/overview) and [MCP Apps API documentation](https://apps.extensions.modelcontextprotocol.io/api/)
- [Cloudflare stateless MCP handler](https://developers.cloudflare.com/agents/model-context-protocol/apis/handler-api/) and [MCP authorization](https://developers.cloudflare.com/agents/model-context-protocol/protocol/authorization/)
- [Apple RSS feed requirements](https://podcasters.apple.com/support/823-podcast-requirements)
- [Podcast Namespace specification](https://github.com/Podcastindex-org/podcast-namespace/blob/main/docs/1.0.md)
- Existing repository docs: `docs/architecture.md`, `docs/mcp.md`, `docs/install.md`, `docs/access.md`, `docs/operations.md`, and `docs/distribution.md`.

## 17. Copyable kickoff instruction

> Implement the first pass specified in this document in the existing R2cast repository. Preserve the user's existing files, data identities, feed URLs, GUIDs, and public media. Use Effect v4 for the core and SDK, Alchemy for actual infrastructure ownership, and Kumo for optional task UI. Keep MCP/CLI workflows complete without the studio. Agents may publish only with an explicit grant; new agent connections cannot publish by default. Separate working revisions from released revisions so edits never leak into the live feed. Support finished-media upload/playback/replacement and markers, with no audio editing. Work through the phases and acceptance matrix, verify real behavior, and report exact blockers rather than silently downgrading requirements or claiming unrun tests passed. Treat the broader catalog as deferred scope. Complete locally reviewable implementation and packaging before proposing any live deployment or package publication.
