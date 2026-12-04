# Operations and recovery

## Publication and permissions

Inspect releases through `get_release`, `list_releases` or `podstead release get --show SLUG --id ID`. Only `completed` confirms all public writes and the released manifest committed. `publishing` with an error retains its frozen snapshot and retries after a minute. The error names the failed attempt, the R2 step and object that failed or stalled, and the UTC time of the next automatic try, for example `Attempt 1 failed: Reading private audio uploads/show/ID.mp3 did not respond within 30 seconds. Podstead tries again automatically at 2026-12-03 16:02:00 UTC.` Use `retry_release` to try sooner. A `publishing` release without an error is the attempt in progress; an attempt stops at the first R2 call that exceeds its limit.

| R2 call during publication, restore or upload completion                      | Limit                     |
| ----------------------------------------------------------------------------- | ------------------------- |
| Object check (`head`), opening a private read (`get`), closing a stopped copy | 10 seconds                |
| Feed, page, chapters, page removal, upload abort and invalid-upload removal   | 30 seconds                |
| Media copy from private to public R2                                          | 30 seconds for each chunk |
| Saving the copied media after its last byte, finishing a multipart upload     | 60 seconds                |

A media copy streams chunk by chunk. It fails only when one read or write makes no progress within its limit, so a large file on a slow connection keeps copying. The feed and page writes only replace an object uploaded before the attempt started. A write that timed out and lands later cannot overwrite a newer feed or page. Copied media and chapters use immutable keys, so a late copy writes the same bytes. A late page removal is not guarded; the next publication with pages enabled writes the page again. A `conflicted` release needs new preparation against current released references. Do not edit a job's pinned references directly.

Requests have their own R2 limits, so an upload, preview or check never waits on R2 forever. A request that hits one gets the usual retryable `Storage` error naming the step, for example `Writing upload part 3 of uploads/show/ID.mp3 did not respond within 30 seconds.` Retry it with the same upload address or idempotency key.

| R2 call during a request                                                                                       | Limit                     |
| -------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Preview and distribution checks (`head`), media and preview serving (`head`, opening the `get`), upload checks | 10 seconds                |
| Starting, cancelling or removing an upload                                                                     | 30 seconds                |
| Upload part body, served media body, upload header read                                                        | 30 seconds for each chunk |
| Saving an upload part after its last byte                                                                      | 60 seconds                |

Bodies stream chunk by chunk, so a large part or a long download on a slow connection keeps going; only a chunk that makes no progress within its limit fails. Served media that cannot be checked or opened in time answers `503` with `Retry-After: 10` instead of hanging. A body that stalls after the response started is cut off rather than left open; players can resume with a byte range.

Revoking a collaborator or grant prevents new commands, transfer access and previews, including replay with old credentials. Accepted schedules survive revocation by policy. Owners can cancel queued/scheduled jobs explicitly. Cancellation after activation reports the real status; it does not pretend publication was prevented. Keep grant credentials, owner sessions, installation state and media backups private.

## Metadata and media backups

```sh
podstead backup
podstead backup --out /path/to/backup-dir --show my-show
```

`podstead backup` uses the connection profile (owner Access token or agent credential). From a source checkout, `npm run build && npm run backup -- https://studio.example.com [--out DIR] [--show SLUG]` runs the same code (`packages/cli/src/backup.ts`) and signs in with `cloudflared access token` (requires `cloudflared` on `PATH`) or `PODSTEAD_MCP_TOKEN_FILE`. By default it writes private NDJSON files for each podcast plus `directory.json` (non-secret show registry, collaborator list, and grant metadata when permitted by `grants:manage`) under `backups/<timestamp>/`. Pass `--out <dir>` to write directly to a chosen directory (created with mode `0700`); existing `directory.json` or `<slug>.ndjson` files are never overwritten. Per-show exports cover working documents, immutable revisions, released manifest, jobs, command receipts, audit records, distribution and public asset promotion records. Pagination carries a consistency token; changed metadata rejects the export and removes the partial file.

Each `<slug>.ndjson` starts with the header `{"format":3,"slug":"<slug>"}`, followed by one `export_metadata` record (`{"table","values"}`) per line. `restore_podcast` takes this file unchanged as `ndjson`.

This does not back up media, OAuth KV, installation signing secrets/tokens, Alchemy state, or Cloudflare configuration. Copy both R2 buckets separately using your own authorized backup process, preserving object keys and metadata. Independently secure OAuth KV and Alchemy state (or configure `"state": { "backend": "cloudflare" }` in `installation.local.json`) for installation recovery. A metadata file alone cannot restore an installation.

## Automated metadata restore

Restore R2 media objects first, preserving original object keys and HTTP metadata in the target `PUBLIC` (and `PRIVATE`) buckets. `restore_podcast` is owner-only (`grants:manage`) and fails closed: it refuses to write to any non-empty podcast Durable Object, validates every `format: 3` NDJSON record against strict schemas (show documents written by earlier versions are first upgraded to the current shape, the same way the Worker reads them; the backup file is not changed), and verifies every `public_assets` key exists in `PUBLIC` R2 before committing.

Run a dry run first to verify schemas, empty targets, and R2 object keys without mutating state:

```sh
podstead restore /path/to/backup-dir --dry-run
podstead restore /path/to/backup-dir
```

From a source checkout: `npm run restore -- https://studio.example.com /path/to/backup-dir [--dry-run]`. A dry run returns `dryRun: true` with `wouldRegenerateFeed` and `wouldRegeneratePage`; a live restore returns `dryRun: false` with `feedRegenerated` and `pageRegenerated`. A missing public file fails with `Precondition` and lists the keys to copy into the `PUBLIC` bucket.

Pass `--show <slug>` to restore a single show. For each show, `restore_podcast` reserves the address in `Directory`, commits all tables in a single SQLite transaction (preserving `podcastGuid`, episode `guid`, `guidIsPermaLink`, `publishedAt`, revisions, releases, distribution, and audit history), regenerates public `feed.xml` (and `index.html` / chapter JSON when applicable) from `released_manifest`, and then lists the show in `Directory`. If a restore stops partway, run the same command with the same backup again; it finishes the unfinished shows and reports the already-restored ones without changing them. When `directory.json` includes active collaborators, the restore re-registers them; grant secrets and OAuth tokens are excluded from backups, so collaborators and agents must re-authorize after recovery.

Published media is immutable and retained even after withdrawal. Private originals are retained as well. The private-bucket lifecycle aborts incomplete multipart sessions; it does not delete completed media. There is no automatic orphan-media garbage collector.

## Deployment state and failures

Use the original `.alchemy/state`, stack name, stage and installation JSON for upgrades. The local `.podstead/install.lock` prevents cooperating concurrent applies on one filesystem. After a crashed apply, first confirm its process stopped, then recover state and rerun plan; do not delete state to retry. Protect flags prevent routine destructive resource removal. Account-specific planning requires the real resource inventory; local tests cannot prove deployment health.

Distribution records use optimistic revisions and command receipts. Podcast Index calls record a pending lease before the network call. A lost provider response is not proof of failure; use a new explicit `check` operation against the same feed before another submission. Apple, Spotify and Amazon remain guided owner flows. Private preview URLs expire after five minutes; request another through the same authorized operation rather than embedding them permanently.
