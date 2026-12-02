# Operations, migration and recovery

## Publication and permissions

Inspect releases through `get_release`, `list_releases` or `podstead release get --show SLUG --id ID`. Only `completed` confirms all public writes and the released manifest committed. `publishing` with an error retains its frozen snapshot and retries after a minute. Use `retry_release` to rearm an accepted job. A `conflicted` release needs new preparation against current released references. Do not edit a job's pinned references directly.

Revoking a grant prevents new commands, transfer access and previews, including replay with old credentials. Accepted schedules survive revocation by policy. Owners can cancel queued/scheduled jobs explicitly. Cancellation after activation reports the real status; it does not pretend publication was prevented. Keep grant credentials, owner sessions, installation state and media backups private.

## Metadata and media backups

```sh
npm run build
npm run backup -- https://studio.example.com
```

The backup uses a human token from `cloudflared access token`, or `PODSTEAD_MCP_TOKEN_FILE` for a suitably scoped reader. It writes private NDJSON files under `backups/`. It exports working documents, immutable revisions, released manifest, jobs, command receipts, audit records, distribution, schema versions, old upload recovery mappings, promotion records and migration notes. Pagination carries a consistency token; changed metadata rejects the export and removes the partial file. The export API remains usable when public-feed migration is blocked.

This does not back up media, OAuth KV, installation grants/secrets, Alchemy state, or Cloudflare configuration. Copy both R2 buckets separately using your own authorized backup process, preserving object keys and metadata. Independently secure Directory storage/OAuth and Alchemy state for installation recovery. A metadata file alone cannot restore an installation. Automated full restore is deferred; test your manual recovery before relying on a backup.

Published media is immutable and retained even after withdrawal. Private originals are retained as well. The private-bucket lifecycle aborts incomplete multipart sessions; it does not delete completed media. There is no automatic orphan-media garbage collector.

## Data migration from the original studio

Migration 1 seeds immutable working revisions from the existing documents. Migration 2 adds release/receipt/audit/upload tables without dropping old tables. An existing published or scheduled state is marked for reconciliation. Before publication is allowed, R2cast reads the current public RSS from R2 and reconstructs only its represented released fields, preserving GUIDs, media URLs and original publication dates.

Current mutable documents are not claimed to be historical snapshots. If their title, notes or settings differ from RSS, they remain private working changes. Reconstructed released revisions receive new unique revision numbers; future edits continue above them. Episodes omitted from the current feed remain private until explicitly released. Missing historical fields get conservative defaults; the released baseline uses a 1000-item capacity so it never silently drops one of the reconstructed items. A migration note and audit event record this policy.

Future legacy schedules are pinned to their existing working revision and retain their accepted date. Distribution, old agent-upload mappings and public promotion records remain in place. The reconciliation transaction is idempotent, checks the feed ETag against concurrent changes, and arms a durable wake before committing scheduled jobs. It does not rewrite public objects during migration.

A missing/unparseable public feed, unknown GUID, missing enclosure, changed feed ETag, incompatible media URL or invalid metadata blocks reconciliation. The old public objects are preserved. Export metadata, restore the known public snapshot/media from backup or deliberately reconcile the discrepancy before retrying. The implementation does not guess that unpublished drafts were live.

## Compatibility and rollback

Old API reads adapt the new model. Legacy writes save through the core; explicit visibility changes are translated to exact releases. Saving a live episode's title or show settings no longer republishes automatically. Use a task view or CLI to prepare and publish the correction. A first schedule requires released show settings. Compatibility-studio notices and task links explain the private-save behavior.

The schema changes are additive, but rolling back code is **not** sufficient: the old publisher reads mutable documents/status columns and cannot honor the new manifest/release model. Stop writes and alarms, restore a consistent pre-upgrade metadata backup and matching code/configuration, then verify feeds and identities before reopening writes. Do not deploy the old publisher over post-migration data. Keep bucket copies and current public objects until the migration is proven.

## Deployment state and failures

Use the original `.alchemy/state`, stack name, stage and installation JSON for upgrades. The local `.r2cast/install.lock` prevents cooperating concurrent applies on one filesystem. After a crashed apply, first confirm its process stopped, then recover state and rerun plan; do not delete state to retry. Protect flags prevent routine destructive resource removal. Account-specific planning and adoption verification require the real resource inventory; local tests cannot prove them.

Distribution records use optimistic revisions and command receipts. Podcast Index calls record a pending lease before the network call. A lost provider response is not proof of failure; use a new explicit `check` operation against the same feed before another submission. Apple, Spotify and Amazon remain guided owner flows. Private preview URLs expire after five minutes; request another through the same authorized operation rather than embedding them permanently.
