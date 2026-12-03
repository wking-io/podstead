# Architecture

Podstead has one authorization and command vocabulary shared by HTTP, remote MCP, local stdio, CLI and task UI. Working content and released content are separate.

| Path                          | Responsibility                                                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `packages/contracts`          | Effect schemas, operation registry, capabilities, typed errors and outputs                                                         |
| `packages/core`               | Effect services for transactions, assets, scheduler, runtime and actor; revision saves, validation, release transitions, publisher |
| `apps/worker/storage`         | SQLite schema initialization, immutable history, manifest, releases, receipts and audit persistence                                |
| `src`                         | Durable Object/R2 adapters, HTTP/MCP/OAuth, rendering, distribution                                                                |
| `packages/sdk`                | Public Effect client, injected transport, schema decoding and bounded resumable transfer                                           |
| `packages/cli`                | Headless product commands, checked local files, stdio and packaged installation                                                    |
| `packages/ui`, `apps/task-ui` | Controlled Kumo primitives, task compositions, registry and browser/MCP Apps adapters                                              |
| `infra`                       | Alchemy stack and shared validated installation configuration                                                                      |

See [workflow state machines](state-machines.md) for state diagrams, transition owners and recovery rules.

## Revision and publication model

A save checks the caller's capability and expected working revision, verifies asset scope/metadata, inserts an immutable revision and advances only the working document. A save whose result equals the working revision returns that revision without inserting another. Receipts are scoped by actor, operation, resource and idempotency key. Different input with the same key conflicts. Authorization is evaluated before receipt replay.

The manifest references exact released show/episode revisions and original episode publication timestamps. Preparing a release stores immutable target references and expected released state. It has no public effect. Publishing/scheduling records the authorizing principal and grant IDs, validates readiness, and durably arms the publisher. Expiry/revocation does not revoke an already accepted release.

Only one publication generation activates at a time per show. The alarm checks target preconditions, freezes a manifest, promotes immutable media, writes chapters and an optional page, then writes RSS last. The manifest commits after public writes. A lost acknowledgement leaves the same frozen generation in `publishing`; retry writes identical content and then commits. Another episode's pending release merges into the next manifest. Draft fields never enter rendering.

R2 objects cannot commit atomically with SQLite or each other. During a retry, RSS or the optional page can already show the accepted frozen generation while its release is still `publishing`. No feed refers to media before successful promotion. `completed` means all writes and the manifest commit finished. Old media is retained, including after withdrawal. An explicitly released `publicPages: false` removes the generated page after RSS is written.

Scheduling targets an episode only; release show settings first. Later show releases apply normally to a scheduled episode's eventual feed generation. The episode revision remains pinned. Cancellation before activation changes the job to `cancelled`; an activated job reports its actual state. Pending releases for the same target must be cancelled explicitly. Changed base references become `conflicted` and require a new release.

The scheduler arms a wake before acceptance commits. An in-flight acceptance guard prevents an idle publisher from deleting that wake. Alarms otherwise sleep when no work remains. Media/network failures retain a frozen snapshot and rearm a retry, with readable failure status.

Canonical release reads and retry policy use the release module alongside prepare, accept and cancel. Receipt decoding and replay checks remain with release mutation policy; the dispatcher does not reconstruct them. Distribution tracking has its own optimistic revisions and provider receipts.

## Security and media

Human identity comes from verified Access JWTs, or loopback-only development. The configured owner email has installation authority; other identities require explicit collaborator membership. Grants bind agents to explicit shows and capabilities. New grants lack publication, scheduling, withdrawal and credential-administration capabilities. OAuth uses PKCE, bound one-use consent, default-unchecked publishing authority and the same persisted principal grants. Bearer tokens are not embedded in UI resources.

JSON input, consent forms and provider responses share bounded byte reading, with protocol-specific limits and error responses. Malformed operation requests are non-retryable client errors.

Transfers use a separate bounded binary path, persisted part receipts and short-lived upload-scoped tokens. New completion checks signatures, artwork bounds and byte counts. Preview tokens are asset-scoped, expire after five minutes, and recheck grant and collaborator revocation. The CLI holds an authorized file descriptor and reads one part at a time. Audio duration is supplied, not secretly estimated or verified. Replacement clears markers unless explicitly retained and revalidated. There are no audio editing/transcoding services.

There is no permanent admin dashboard in the default local build, deployment or CLI package. The root returns machine-readable service discovery. Build output in `.podstead/assets` contains only task resources and security headers. Only the task UI is shipped.

Standalone and inline task delivery use the same SDK command and upload implementation. HTTP and MCP Apps adapters own their credential and delivery policies; resumption, receipt checks and completion belong to the SDK. A selected upload keeps its recovery identity independently of metadata edits.

Task UI calls the same operations. Completed commands remain successful when a readiness refresh, preview or return to the host fails. Follow-up recovery retries that unfinished work without repeating the command, and saves preserve edits made while the request was in flight. Only an explicit `open_view` carries MCP Apps UI metadata. Unsupported hosts receive a standalone authenticated URL. Private responses use no-store; the standalone task CSP remains restrictive. Inline resources are delivered through the MCP host's resource/CSP mechanism, without weakening standalone task headers.

## Deployment boundaries

Each user deploys the management Worker, Directory/Podcast objects, OAuth KV and both media buckets to their Cloudflare account. Remote MCP is the primary management interface across devices. The optional local CLI adds filesystem access and scripting; it is not required to keep the hosted server running.

`Directory` stores show addresses, scoped agent grants, individual collaborator memberships and installation receipts. Only `ownerEmail` is an owner. OAuth grants issued to a collaborator retain their membership ID; every request rechecks it. Replacing a membership does not reactivate earlier connections. See [access](access.md).

The marketing site and docs form one separate static Worker. `sites/scripts/build.mjs` combines landing output at `/` with docs output at `/docs/`. `sites/cloudflare.config.ts` owns the production domain. Neither static site receives podcast storage bindings.

The v0.1 schema initializes fresh storage. There are no earlier API adapters. Documents saved by an earlier v0.1 deployment are upgraded to the current shape when read and are never rewritten (`apps/worker/storage/stored-show.ts`). External RSS import preserves episode GUIDs and publication dates through explicit import operations.

Listeners use the public R2 custom domain directly. A management Worker outage leaves the last published objects available. OAuth KV is management storage, not a listener cache. See [operations](operations.md) for backups and recovery and [the task UI deep dive](task-ui.md) for browser delivery.
