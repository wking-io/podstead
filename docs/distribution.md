# Distribute a podcast

Ask your agent to open distribution for your podcast, or run:

```sh
podstead view distribution --show my-show
```

The canonical operation is `open_view({slug: "my-show", view: "distribution"})`. It returns an authenticated browser link and an inline MCP Apps resource. This is a focused, on-demand Kumo view; no permanent dashboard is deployed. It works from 320 px wide and uses the same controlled components in both deliveries.

The view provides a copyable RSS feed, verification email, readiness checks, official platform links and instructions, and saved listing progress for Apple Podcasts, Spotify, Amazon Music and Podcast Index. Saving a status only updates Podstead. Opening or refreshing the view does not submit a feed or call a directory API. Platform sign-in, verification and final registration happen in the platform's own flow. The Podcast Index API remains a separate explicit agent operation.

## Before submitting

Complete the show settings, upload square 1400–3000 px artwork, and publish an episode or trailer. In Distribution, refresh the readiness checks. A local development feed cannot be fetched by directories: deploy with a public HTTPS media hostname first.

The checks cover:

- Required show metadata and an owner email for verification messages.
- A public HTTPS feed address rather than localhost or an IP literal.
- At least one episode whose publication date has arrived.
- The generated RSS object, its recorded address and revision, and its latest episode.
- The current artwork and latest published audio in public R2, with matching storage metadata.

These are preflight checks, not provider approval. They do not fetch the public hostname, test DNS/TLS, validate artwork dimensions or audio codecs, or inspect every historical enclosure. Open the public feed, confirm the hostname is reachable, and preview the audio. Each directory performs its own validation and review.

On an installation upgraded from before Distribution, ask the agent to rebuild the feed once for each show. New RSS objects contain publication metadata used by the checks. Existing feeds and enclosure URLs stay unchanged.

## Guided submission

| Directory      | Podstead prepares                                             | Owner finishes                                            |
| -------------- | ------------------------------------------------------------- | --------------------------------------------------------- |
| Apple Podcasts | The official Podcasts Connect URL with the RSS feed prefilled | Sign-in, rights confirmation, availability and submission |
| Spotify        | RSS URL, owner email and the Spotify for Creators link        | Sign-in, add/claim flow and emailed verification code     |
| Amazon Music   | RSS URL and the Amazon submission link                        | Sign-in, license agreement and ownership verification     |

Opening a link does not submit anything or change the saved status. After completing the provider's flow, choose **Submitted · awaiting listing** and save. When the show is available, save its HTTPS listening link and choose **Listed**. Notes can record review issues or next steps. These records are explicitly labeled **owner-reported**, not verified by the provider.

For an existing show, claim or update the original listing rather than submitting again. If the feed address changes, update it in the provider's account; Podstead highlights the address change and blocks automatic resubmission until the owner records the updated state.

Official instructions: [Apple submission](https://podcasters.apple.com/support/897-submit-a-show), [Apple prefilled feed URL](https://podcasters.apple.com/support/829-validate-your-podcast), [Spotify claim and verification](https://support.spotify.com/us/creators/article/claiming-your-podcast-on-spotify-for-creators/), [Amazon podcast submission](https://artists.amazonmusic.com/faqs).

## Optional automatic submission: Podcast Index

Podcast Index exposes a documented add-by-feed-URL API. It requires a key with **write or publisher permission**, which must be obtained from Podcast Index. A normal read-only API key is insufficient for submission. This integration does not register the podcast with Apple, Spotify or Amazon. [Podcast Index API documentation](https://podcastindex-org.github.io/docs-api/)

After obtaining your own credentials, install them as Worker secrets:

```sh
npx cf workers secrets update PODCAST_INDEX_KEY --worker <installed-worker-name>
npx cf workers secrets update PODCAST_INDEX_SECRET --worker <installed-worker-name>
```

Enter each value at the `cf` prompt. Keep credentials out of source control and the browser. For local integration development, the same optional names can go in ignored `.dev.vars`; an actual submission still requires a published HTTPS feed.

Once credentials are installed and readiness checks pass, explicitly invoke `distribution_action` with `provider: "podcast_index"` and `action: "submit"`, the current record revision, and an idempotency key. Podstead sends the feed through the API and records a submission receipt. The receipt does not prove indexing has completed. A later explicit `action: "check"` queries by feed URL; a matching returned feed is recorded as an API-confirmed listing. These actions are not triggered by the on-demand view, which provides guided links and progress tracking.

Requests use a fixed provider API origin, signed headers, bounded response bodies, an eight-second timeout and no redirect following. Credentials and raw provider errors are not returned to the browser or MCP client. Actions run on demand, without cron jobs or background polling. This keeps idle cost unchanged.

Podstead records an attempt before contacting the provider. Concurrent requests are held off for 30 seconds. If a process stops or a reply is lost, refresh and check the listing before retrying. A retry uses the same feed URL; Podcast Index's add-by-feed endpoint returns the existing feed when already registered. Successful submissions are also deduplicated locally. An interrupted request never becomes a false success. Owner edits made during a provider request take precedence over its delayed response.

To disable the integration, run `npx cf workers secrets delete PODCAST_INDEX_KEY --worker <installed-worker-name>`. Saved distribution records remain available.

## MCP and API

Both MCP transports expose `get_distribution({slug})`, returning readiness, submission links, owner steps and saved records. Use `open_view({slug, view: "distribution"})` when you want the focused UI. It reads local state and storage only: it does not call directory APIs or submit feeds. Example prompt:

> Check whether `my-podcast` is ready for distribution and give me the remaining steps and submission links.

Default agent credentials cannot publish or change distribution. An explicit `distribution:write` grant enables the canonical `save_distribution` and `distribution_action` operations, including supported Podcast Index calls. Publishing remains a separate capability. The compatibility owner API uses a verified human Access session:

| Method | Path                                                 | Purpose                                                |
| ------ | ---------------------------------------------------- | ------------------------------------------------------ |
| GET    | `/api/shows/:slug/distribution`                      | Checks, provider instructions and saved records        |
| PUT    | `/api/shows/:slug/distribution/:provider`            | Save `{record: {status, listingUrl, notes}, revision}` |
| POST   | `/api/shows/:slug/distribution/podcast_index/submit` | Submit a ready feed, with `{revision}`                 |
| POST   | `/api/shows/:slug/distribution/podcast_index/check`  | Query the listing, with `{revision}`                   |

Provider IDs: `apple`, `spotify`, `amazon`, `podcast_index`. Owner-editable statuses: `not_submitted`, `submitted`, `listed`, `needs_attention`. A listing URL is required for owner-reported `listed`. Revisions prevent one tab from silently overwriting another. Conflicts preserve entered fields; **Reload saved status** replaces only that platform’s edits. **Refresh readiness** keeps all unsaved platform edits. Read-only clients see the same feed, instructions and progress with editing disabled. Other providers reject automatic submission requests.

Distribution records live in each podcast's existing SQLite object. Changing a record does not rebuild the RSS feed or trigger publication. Metadata backups include the records in format 3 and detect changes during export. Distribution uses the existing Podcast DO; OAuth authentication adds its separate KV binding.
