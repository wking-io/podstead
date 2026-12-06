# Migrate an existing podcast

Use the [podstead-migrate skill](../skills/podstead-migrate/SKILL.md) with the local stdio MCP. Import keeps content private; publishing and switching the old feed remain separate actions. The importer preserves original episode GUIDs, their `isPermaLink` semantics, publication dates, season/episode numbers, HTML show notes, episode `podcast:contentLink` entries (address and link text), episode `podcast:transcript` files (type, language and captions flag), and the podcast namespace show GUID when supplied.

Build with `pnpm run build`. Install the skill by copying `skills/podstead-migrate` into your agent's skill directory (Codex: `~/.codex/skills/`). The packed CLI also carries it at `dist/skills/podstead-migrate`. Configure the [local MCP](mcp.md#local-stdio-and-files) and set `PODSTEAD_UPLOAD_ROOT` to an existing private folder for snapshots and downloads. Restart an already-running MCP server after upgrading.

Example request:

> Use podstead-migrate to inspect my RSS feed at FEED_URL and stage a private migration into SHOW_SLUG. Keep my current feed live. Show me the comparison before publishing or switching anything.

## MCP operations

| Operation                  | Availability     | Result                                                                                                                          |
| -------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `inspect_podcast_feed`     | Local            | Capture an immutable RSS snapshot; return show metadata and 20 episodes per page. Subsequent pages use `snapshot` and `after`.  |
| `download_feed_asset`      | Local            | Copy artwork, one episode, or one of its transcripts (`transcript` index) into the upload root; return its path and SHA-256.    |
| `upload_file`              | Local, existing  | Upload the local file to private storage with resumable transfer receipts.                                                      |
| `import_episode`           | Local and remote | Create a private episode preserving source identity and date; requires `drafts:write`.                                          |
| `verify_podcast_migration` | Local            | Compare source/replacement metadata and probe a page of public media. Follow every `next` and require a stable target snapshot. |
| `check_feed_redirect`      | Local            | Verify that the old URL returns 301 and ends at the expected new URL; no configuration changes.                                 |

CLI equivalents use JSON files: `podstead migration inspect|download|verify|redirect --file input.json --upload-root DIR`. Inputs match their local MCP tool. The canonical importer also works with `podstead call import_episode --file input.json` and the SDK. Local inspection does not require a running Podstead installation.

## Locked feeds

A feed with `<podcast:locked>yes</podcast:locked>` asks other hosts not to import it unless the owner agrees. It protects podcasters from someone copying their public feed and claiming the show. Inspection reports `lock.locked`, the owner email (the tag's `owner` attribute, or else the `itunes:owner` email), and a plain `lock.status`.

A locked snapshot can't be downloaded or imported. There are two ways forward:

- Unlock the feed at the current host, then inspect the URL again. This is the usual path when you move your own show.
- Confirm ownership. With the snapshot from a locked inspection, pass the owner email as `confirmOwner` to `inspect_podcast_feed`, or run `podstead migration inspect --file input.json --confirm-owner EMAIL`. The email must match the feed's owner email. Agents must ask the human to type it and never fill it in themselves.

Podstead saves the confirmation next to the snapshot (`podstead-feed-SNAPSHOT.owner.json`). It covers every episode in that snapshot. Inspected sources then carry `lock.confirmedOwner`, and each `import_episode` writes the email, feed URL and snapshot hash to the show's audit log. A new snapshot needs a new confirmation. Podstead doesn't email the owner a code; it has no mail service for that, so the confirmation is the human's own statement.

`import_episode` takes `{slug, source, episode, idempotencyKey}`. Use `source` and `episode` from inspection, replacing `episode.audio` with the uploaded asset. Keep `episode.contentLinks` as inspected. Each inspected episode also lists `transcripts` (`url`, `type`, `language`, `captions`). For each one, call `download_feed_asset({snapshot, episode, transcript})`, upload the returned path with `upload_file`, and pass `episode.transcripts: [{file: uploadedAsset, language, captions}]` in the same order. `source` contains `feedUrl`, `guid`, `guidIsPermaLink`, `publishedAt`, `enclosureUrl`, `bytes`, `type`, and `lock` for a locked feed. The stored `importedSource` leaves out `lock`. The GUID determines a stable destination ID within the show. Retry with the original key and unchanged input. A second key with identical content reuses the episode; different source or content returns a conflict. A later correction uses the existing episode's `save_episode` operation, preserving its import identity. To add content links to a draft imported without them, save only that field: `save_episode({slug, id, revision: working.revision, episode: {contentLinks}, idempotencyKey})`. The GUID, import source and original date stay unchanged. Transcripts work the same way: upload each file, then save `{transcripts: [{file, language, captions}]}`.

Save the inspected show with its uploaded artwork. The inspected show has `locked: true` unless the source feed says `<podcast:locked>no</podcast:locked>`; then it is `false` and inspection warns. `migrationSourceUrl` makes the renderer emit `itunes:new-feed-url` pointing at the current canonical public feed. Preserve the inspected `feedLimit`; a smaller limit can hide imported episodes. The importer accepts previously published episodes, not future releases. Ordinary episodes retain their existing publication behavior.

If you need a new installation, use an unused media hostname such as `podcasts.example.com`. [Check both hostnames before installing](https://podstead.wking.dev/docs/start/install/#choosing-your-hostnames).

## Verification boundaries

A comparison covers the supplied feed snapshot, not episodes omitted by the previous host. Confirm full archive coverage before cutover. All pages must pass media checks; one successful page is insufficient. The check reports unsupported source fields as unresolved preservation issues rather than calling the migration lossless. It compares each episode's content links (address, link text and order). A content link without a distinct HTTPS address, or beyond the tenth, is reported as not preserved. It also compares each episode's transcripts by count, order, type, language and captions flag, so a missing transcript is reported. It does not compare transcript text or check that the public transcript file loads. A transcript with an unsupported type, an invalid language tag, or beyond the fifth is reported as not preserved. Audio checks verify public range responses, size, and MIME type; they do not decode audio or prove content identity at the public endpoint. Artwork checks verify availability/type; they do not compare pixels. Actual upload completion still runs the normal media validation.

The current parser supports public RSS 2.0 feeds up to 8 MB and 1–1000 episodes, MP3/M4A audio, and PNG/JPEG artwork. Private authenticated feeds, DTD/custom entities, unsupported namespace data, and larger archives require further support. Show categories, subcategories and copyright are imported and compared. A source line such as `© 2024 Will King` or `Copyright 2019-2024 Name` becomes an automatic notice for that holder, so Podstead dates it by the latest released episode; verification compares the holder, not the year. Any other wording, including "All rights reserved" or a licence, is kept as custom text with a warning. Categories outside Apple's current list, subcategories under the wrong category, and categories beyond Apple's two are left out and reported. Unsupported episode extensions are reported. Missing GUIDs use their original enclosure URLs and produce a review warning. Incorrect enclosure lengths or changing dynamic-ad downloads stop the copy; source discrepancies must be resolved deliberately.

Network helpers accept public HTTP(S) hostnames on standard ports, pin connections to validated public IPv4 DNS answers, revalidate every redirect, send no installation credentials, reject HTTPS downgrades, and enforce size/time bounds. IPv6-only hosts are not supported. Snapshot filenames derive from content hashes; local reads stay within the authorized folder. Snapshots and media persist for recovery and may be removed by the owner after completion.

Before cutover, confirm that the verified replacement uses your [final media hostname](https://podstead.wking.dev/docs/start/install/#choosing-your-hostnames). If the feed URL changes, point the old feed’s 301 at the verified URL.

Lock the Podstead feed before unlocking the old one. Hosts often require unlocking before they allow a redirect, and an unlocked feed can be imported by anyone. Release the show with `locked: true` and an owner email, confirm the public feed has `<podcast:locked owner="EMAIL">yes</podcast:locked>`, then unlock the old feed and set its 301.

No migration operation changes the old hosting account, DNS, redirect rules, or directory listings. Keep existing directory identities, retain old media URLs, and follow the [skill's cutover procedure](../skills/podstead-migrate/SKILL.md#cut-over-and-follow-through). Apple requires keeping the redirect and migration tag for at least four weeks. [Apple's RSS change instructions](https://podcasters.apple.com/support/837-change-the-rss-feed-url)

Run `pnpm run test:migration` for parser, local MCP, snapshot, and network boundary tests; `pnpm test` includes import/publication/remote MCP integration. The workflow reuses the existing release state machine and durable command receipts.
