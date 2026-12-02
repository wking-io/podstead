# Operations and recovery

## Publication and permissions

Inspect releases through `get_release`, `list_releases` or `podstead release get --show SLUG --id ID`. Only `completed` confirms all public writes and the released manifest committed. `publishing` with an error retains its frozen snapshot and retries after a minute. Use `retry_release` to rearm an accepted job. A `conflicted` release needs new preparation against current released references. Do not edit a job's pinned references directly.

Revoking a collaborator or grant prevents new commands, transfer access and previews, including replay with old credentials. Accepted schedules survive revocation by policy. Owners can cancel queued/scheduled jobs explicitly. Cancellation after activation reports the real status; it does not pretend publication was prevented. Keep grant credentials, owner sessions, installation state and media backups private.

## Metadata and media backups

```sh
npm run build
npm run backup -- https://studio.example.com
```

The backup uses a human token from `cloudflared access token` (requires `cloudflared` on `PATH`), or `PODSTEAD_MCP_TOKEN_FILE` for a suitably scoped reader. It writes private NDJSON files for each podcast plus `directory.json` (non-secret show registry, collaborator list, and grant metadata when permitted by `grants:manage`) under `backups/`. Per-show exports cover working documents, immutable revisions, released manifest, jobs, command receipts, audit records, distribution and public asset promotion records. Pagination carries a consistency token; changed metadata rejects the export and removes the partial file.

This does not back up media, OAuth KV, installation signing secrets/tokens, Alchemy state, or Cloudflare configuration. Copy both R2 buckets separately using your own authorized backup process, preserving object keys and metadata. Independently secure OAuth KV and Alchemy state (or configure `"state": { "backend": "cloudflare" }` in `installation.local.json`) for installation recovery. A metadata file alone cannot restore an installation. Automated full restore is deferred; test your manual recovery before relying on a backup.

Published media is immutable and retained even after withdrawal. Private originals are retained as well. The private-bucket lifecycle aborts incomplete multipart sessions; it does not delete completed media. There is no automatic orphan-media garbage collector.

## Deployment state and failures

Use the original `.alchemy/state`, stack name, stage and installation JSON for upgrades. The local `.podstead/install.lock` prevents cooperating concurrent applies on one filesystem. After a crashed apply, first confirm its process stopped, then recover state and rerun plan; do not delete state to retry. Protect flags prevent routine destructive resource removal. Account-specific planning requires the real resource inventory; local tests cannot prove deployment health.

Distribution records use optimistic revisions and command receipts. Podcast Index calls record a pending lease before the network call. A lost provider response is not proof of failure; use a new explicit `check` operation against the same feed before another submission. Apple, Spotify and Amazon remain guided owner flows. Private preview URLs expire after five minutes; request another through the same authorized operation rather than embedding them permanently.
