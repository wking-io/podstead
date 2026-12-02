# Deep dive: apps/task-ui

`apps/task-ui` delivers Podstead's focused interfaces in a browser tab or an MCP Apps host. It is a small React entry point and transport adapter. The actual screens, forms, permission displays and action workflows live in `packages/ui`; authorization and publication live on the server.

It deploys with the user's management Worker. It is separate from the public marketing site and `/docs`, which share the static website Worker.

## Files and ownership

| File                   | Responsibility                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`           | Mount point and module entry                                                                                                    |
| `src/main.tsx`         | Select browser or embedded delivery, validate view context, adapt calls/uploads, render connection states and synchronize theme |
| `src/host-state.ts`    | Pure connection transitions: connecting, waiting, ready, invalid context, failed                                                |
| `src/mcp-transport.ts` | Effect transport for MCP Apps tool calls and scoped binary transfers                                                            |
| `vite.config.ts`       | Build task assets under `/task/` into `public/task`                                                                             |
| `tsconfig.json`        | Strict React/DOM typing, including shared UI contracts                                                                          |

There is no separate package manifest in this directory. The root build owns it. `packages/ui` and `packages/sdk` are reusable packages; this app composes them for the hosted environment.

## How a view is opened

An agent calls `open_view` with a registered view ID and context such as a show slug, episode ID or release ID. The server checks read permission and returns:

- A browser URL, for example `/task/index.html?slug=my-show&view=episode-review&id=…`.
- The resource URI `ui://podstead/task-v1.html`.
- Validated context for the host to deliver to the embedded app.

Only the explicit `open_view` tool advertises UI metadata. Ordinary reads and writes remain structured tool calls. Opening a view is not publication approval.

The view IDs are `show-setup`, `episode-create`, `episode-review`, `release-publish`, `release-schedule`, `episode-correct` and `distribution`. Their registry, contracts and server checks agree on the accepted context.

## Two delivery modes, one UI

```mermaid
flowchart LR
    A[open_view] --> B[Browser URL]
    A --> C[MCP Apps resource]
    B --> D[SDK HTTP transport]
    C --> E[MCP host transport]
    D --> F[Shared TaskView]
    E --> F
    F --> G[Authorized operations]
    G --> H[Worker and Podcast core]
```

### Standalone browser

When `window.parent === window`, the app decodes the URL query with the `open_view` input schema. Missing or invalid context renders an error instead of guessing a screen. A same-origin SDK client supplies `call` and `upload` to `TaskView`.

The production management host is behind Cloudflare Access. Browser requests use the signed-in person's session; Podstead resolves it to the configured owner or an explicit collaborator. The server checks permissions on every operation. Changing a query parameter cannot grant access to another show.

The app has no permanent navigation shell. Each link identifies the current task. There is no client-side database or separate source of podcast truth.

### Embedded MCP Apps

An iframe starts with a loading view and connects the `App` bridge. The host supplies the `open_view` structured result. The app validates `result.context`, then renders exactly the same `TaskView` used in a tab.

The adapter supplies four capabilities:

| OperationClient member | Embedded behavior                                                              |
| ---------------------- | ------------------------------------------------------------------------------ |
| `call`                 | Invoke `app.callServerTool` through the SDK transport                          |
| `upload`               | Use the SDK's resumable upload workflow and scoped binary URLs                 |
| `result`               | Send compact JSON action results to the host with `updateModelContext`         |
| `openLink`             | Ask the host to open an external URL; report a usable URL if the host declines |

The application does not receive the host's bearer credential. The host owns its MCP connection and authorization. A host without MCP Apps support can use the returned authenticated browser URL. This does not imply every chat client can embed the interface.

## Connection state and ordering

`host-state.ts` has five states:

- `connecting`: bridge handshake is outstanding.
- `waiting`: bridge connected, but task context has not arrived.
- `ready`: valid context is available.
- `invalid-context`: the result was missing or malformed.
- `failed`: bridge connection failed; browser fallback is offered.

Tool context can arrive before the connection promise resolves. A later `connected` event only advances `connecting`, so it cannot replace an already-ready view with a spinner. Once connection fails, subsequent events cannot reopen it implicitly. The transition function has no network or React dependencies and can be tested independently.

## Transport boundaries

`mcp-transport.ts` supplies the SDK's Effect `Transport` service. Command requests pass an abort signal to `callServerTool`, decode the structured envelope and preserve typed domain failures. Missing or invalid host results become transport errors rather than successful empty data.

Binary uploads use direct fetches to short-lived, upload-scoped URLs. They omit browser credentials, reject redirects and propagate cancellation. The server rechecks the parent grant and collaborator membership. Revocation stops an outstanding connection from using its transfer or preview URLs.

The SDK owns part sizing, checked receipts, completion, resumption and cancellation semantics. The app does not implement a second upload protocol. File bytes stay out of model messages; an operation returns asset metadata after validation.

## Where behavior actually lives

`packages/ui/src/index.tsx` dispatches views and composes the content editors, review, playback and release controls. `composition.tsx` supplies shared Kumo primitives. `distribution.tsx` and `recipes.tsx` implement the reference distribution composition. `registry.ts` exposes shipped views, recipes and design guidance to agents.

The stateful UI helpers keep different concerns separate:

- `task-action-state.ts` and `task-action.ts` distinguish command failure from follow-up failure. If a save succeeds but refreshing readiness or returning a result to the host fails, recovery retries that follow-up rather than saving twice.
- `task-load-state.ts` rejects stale or cancelled loads and preserves edits made while a save was in flight.
- `upload-attempt.ts` keeps a selected file's recovery identity stable across metadata edits; a new file gets a new attempt.

These are client workflow guarantees. The server remains authoritative for capability checks, optimistic revisions, idempotency, release readiness and publication. A disabled button is not a security boundary.

## Build and deployment

The root `scripts/build.mjs` builds contracts, SDK, UI and CLI, then runs Vite for this app. Vite emits `/task/index.html` plus hashed JavaScript/CSS under `public/task`. The build then inlines those assets into `public/task/inline.html` for the MCP resource.

The build copies the task assets and security headers to `.podstead/assets`, and includes them in the CLI's packaged deployment artifacts. Thus a user-owned installation serves its own task UI alongside its API and MCP endpoint. Standalone CSP and embedded resource policy are separate mechanisms; neither requires embedding privileged credentials in the page.

The public website build is different: `sites/scripts/build.mjs` combines `sites/landing/dist` at `/` and `sites/docs/dist` at `/docs/` for the single `podstead-website` Worker.

## Theme and layout

The entry point sets the document's light/dark mode from the system preference. An embedded host can override it and send updates. Both delivery modes import the same packaged stylesheet and share typography, spacing, controls and mobile behavior.

The [UI composition guide](ui-design.md) defines those rules. The app does not independently restyle each screen. New views should change shared composition deliberately and be reviewed at 320 px, 390 px, desktop and dark mode.

## Extending it

For a new task, add its context contract and registry entry, implement the screen in `packages/ui`, and connect it to existing authorized operations. Change `apps/task-ui` only when delivery, host integration or transport behavior needs to change. A new screen should not introduce another authentication mechanism or publication implementation.

Local coding agents may compose custom layouts using the SDK and UI kit. `open_view` accepts shipped IDs, not arbitrary source code, and does not deploy a generated layout. That optional authoring workflow is distinct from the remotely hosted task UI available to every collaborator.

Run the build, strict checks, Worker tests for registry/contract changes, `check:ui`, browser tests and reviewed visual comparisons. [Verification scope](ui-verification.md) describes what each check proves.
