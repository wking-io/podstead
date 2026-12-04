# Workflow state machines

Workflow state lives in a named union. Events describe what happened; transition functions decide whether the event is legal. Request and operation identities prevent late responses from advancing newer work.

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
| Stored show upgrades             | [`apps/worker/storage/stored-show.ts`](../apps/worker/storage/stored-show.ts)                                                                                    |
| Local agent workspace            | [`packages/cli/src/workspace.ts`](../packages/cli/src/workspace.ts)                                                                                              |
| npm package release              | [`scripts/release/`](../scripts/release/), run by [`.github/workflows/release.yml`](../.github/workflows/release.yml)                                            |
| Landing prepared artwork         | [`sites/landing/src/prepared-artwork.ts`](../sites/landing/src/prepared-artwork.ts)                                                                              |
| Landing frame caches             | [`sites/landing/src/sketch-preview.ts`](../sites/landing/src/sketch-preview.ts)                                                                                  |
| Landing robot drawing            | [`sites/landing/src/agent-preview.ts`](../sites/landing/src/agent-preview.ts)                                                                                    |
| Landing scythe action            | [`sites/landing/src/reaper-slash.ts`](../sites/landing/src/reaper-slash.ts)                                                                                      |
| Landing setup prompt             | [`sites/landing/src/button-copy.ts`](../sites/landing/src/button-copy.ts)                                                                                        |

## Rules for changes

Add a state when it changes which events or data are legal. Keep the state-specific data with its discriminator; avoid an independent `busy` flag beside optional results and errors. Keep transitions with the module that owns the workflow. Persist recovery information before irreversible effects and validate it when loading.

Test rejected transitions, terminal-state replay, stale callbacks, interruptions and recovery through the same interfaces callers use. State diagrams are a reading aid; transition code and regression tests are the enforcement. Derived display values, normal form fields, caches and simple CRUD records do not need additional machines.
