# Headless publishing and reusable views

There is no permanent admin dashboard in the default installation. MCP, CLI and SDK are the entry points; UI appears only through an explicitly requested task view or a custom interface assembled from the Kumo components. Owner sign-in authorizes actions and does not require a studio.

Build the checkout with `npm run build`. Examples use `podstead` for the packed CLI binary; in a checkout substitute `node packages/cli/dist/main.js`.

## Connect

```sh
podstead connect http://localhost:8787 --profile ./connection.local.json
# Production owner: first sign in with cloudflared access login.
# Save the resulting JWT in a private file, then:
podstead connect https://studio.example.com --access-jwt-file /private/path/access.jwt
# Agent:
podstead connect https://studio.example.com --token-file /private/path/agent.json
```

Profiles default to `~/.config/podstead/connection.json` and are written with mode 0600. `--profile`, `PODSTEAD_PROFILE`, `--url` and `PODSTEAD_URL` select connections. Credential files contain `{"token":"…"}`. Avoid placing secrets directly in command arguments. Human Access JWTs expire; reconnect with a renewed JWT. `CF-Access-Token` and `cf-access-jwt-assertion` are verified by the Worker.

## Create and publish

```sh
podstead podcast create my-show --title "My Show" --key create-my-show
podstead upload my-show cover.png --upload-root /absolute/media --key cover-v1
podstead upload my-show episode.mp3 --upload-root /absolute/media --key audio-v1
```

Copy the returned asset objects into JSON input files. Uploads return metadata, never media bytes. A show file needs `title`, `description`, `author`, `email` and `cover` for publication. An episode file needs `title` and `audio`; set `duration` in seconds if known, with `durationProvenance: "supplied"`. Optional episode fields include plain-text `description`, `explicit`, `type`, `season`, `number` and `markers`. A marker has an `id`, increasing `offset` in seconds, `title`, and optional HTTPS `url`. `contentLinks` lists up to 10 `{href, label}` entries rendered as `podcast:contentLink`; `href` must be a distinct HTTPS address. A patch with only `contentLinks` changes nothing else. `transcripts` lists up to 5 `{file, language, captions}` entries where `file` is an uploaded `.srt`, `.vtt`, `.json`, `.html` or `.txt` asset; they render as `podcast:transcript`. `publicPages` defaults to false for new shows. `locked` defaults to true and writes `<podcast:locked owner="EMAIL">yes</podcast:locked>` with the show's `email`; set it to false to write `no`.

```sh
podstead podcast update my-show --file show.json --key show-v1
podstead episode create my-show --file episode.json --key episode-v1
podstead episode validate my-show --id EPISODE_ID
podstead release prepare --show my-show --show-revision 2 \
  --episode EPISODE_ID --revision 1 --key release-v1
podstead release publish --show my-show --id RELEASE_ID --key publish-v1
podstead release get --show my-show --id RELEASE_ID --wait
```

Substitute the actual revisions returned by saves. Publication is complete only when the release reaches `completed`. The release record and API calls expose errors and recoverable status. `--wait` is explicit; client cancellation does not cancel an accepted job.

Changes to live content remain private. Prepare another release to publish a correction. Show settings are released independently: omit episode arguments to prepare a show-only release. For an episode correction, omit `--show-revision` to retain the released show. The first episode can release show settings and the episode together.

To schedule, first publish the show settings. Prepare an episode-only release, then:

```sh
podstead release schedule --show my-show --id RELEASE_ID \
  --at 2026-12-04T09:00:00-06:00 --key schedule-v1
podstead release cancel --show my-show --id RELEASE_ID --key cancel-v1
```

The timestamp must include a timezone offset or `Z`. Cancellation succeeds before activation; after activation it returns the actual status. A release cannot silently replace an existing pending release for the same target. Prepare with `--withdraw` and publish with `releases:withdraw` authority to remove an episode from RSS. Public media remains available for clients that cached its enclosure URL.

## Agent permissions

An owner creates a grant using a JSON file:

```json
{
  "shows": ["my-show"],
  "capabilities": [
    "podcasts:read",
    "drafts:write",
    "assets:upload",
    "assets:preview",
    "releases:prepare",
    "releases:publish",
    "releases:schedule",
    "releases:cancel"
  ],
  "expiresAt": "2026-12-31T23:59:59Z"
}
```

```sh
podstead grant create --file grant.json --key agent-v1 --output-credential ./agent.local.json
podstead grant list
podstead grant revoke GRANT_ID --key revoke-v1
```

Omitting `capabilities` grants only read, draft, upload, preview and prepare permissions. `podcasts:create` is an explicit installation-level capability. It permits new slugs and adds a separate private-work grant for each successfully created show; it never grants publication on that new show. A creation-only grant may use an empty `shows` array. Revoking the parent credential invalidates these dependent grants. Agents cannot manage grants. Revocation and expiry stop new commands and private previews/uploads. Previously accepted schedules retain their recorded authorization; cancel them explicitly if desired. `--yes` never changes these rules. One-time approval tokens are not implemented.

To authorize publishing later, issue a new credential with the explicit show and publishing capabilities, reconnect the agent with it, and revoke the superseded credential. Grants are not edited in place. Remote OAuth clients can reconnect through consent with the requested capabilities.

Use `podstead call capabilities --file context.json` with `{"slug":"my-show"}` to inspect permissions. All operations are available through `podstead call OPERATION --file input.json`, including distribution, revision reads, metadata export and upload recovery. Inputs, output schemas and descriptions are exported from the SDK.

The CLI supports `podcast list|get|create|update`, `episode create|update|get|validate`, `upload`, `release prepare|publish|schedule|cancel|get|list|retry`, `grant list|create|revoke`, `view`, `connect`, `mcp`, `call` and `install`. `--json` emits machine-readable results/errors. Exit codes: validation or precondition 2, forbidden 3, conflict 4, other failures 1. `podstead COMMAND ACTION --help` lists that action's flags.

## Upload recovery and validation

Reuse the same `--key` and unchanged file to recover an interrupted upload. The server returns completed part receipts and renews short-lived transfer URLs after authentication. The CLI keeps a checked file descriptor open and reads at most one 10 MB part at a time. It rejects traversal and symlinks escaping `--upload-root`; filesystem access is confined to this explicit root. A relative FILE resolves from the current folder when that folder is inside the root, and from the root otherwise; `upload_file` always resolves from the root. Deleting/aborting a transfer uses its `abortUrl` with HTTP DELETE. `get_upload` returns current transfer coordinates without starting another upload. SDK calls accept cancellation through Effect interruption; abandoned multipart uploads have a lifecycle rule in production.

MP3/M4A signatures and bounded PNG/JPEG headers are checked on new transfer completion. Artwork must be square, 1400–3000 px. This is not a full audio decoder or duration verifier; `supplied` duration is an explicit claim. Metadata and completed byte counts are checked again before release. Audio replacement clears markers unless the caller explicitly carries and revalidates them. Private previews last five minutes and support HEAD and byte ranges.

## SDK and UI consumers

Install `effect@^4.1.6` alongside the SDK or UI package. Effect is a peer dependency so the application and public package types share the same runtime version.

```ts
import { Effect } from "effect";
import { createClient } from "@podstead/sdk";

const client = createClient({ url: "https://studio.example.com", headers });
const shows = await Effect.runPromise(client.call("list_podcasts", {}));
```

The SDK uses genuine Effect services and error channels. `Transport` can be injected for an alternate transport; `httpTransport` provides HTTP and binary operations. Schema errors, permission failures and conflicts remain distinct. Mutations are not blindly retried; keep the original idempotency key. Do not embed privileged headers into browser bundles. Browser task views use the owner's same-origin Access session or the host's authorized MCP bridge.

```tsx
import { TaskView, type OperationClient } from "@podstead/ui";
import "@podstead/ui/style.css";

const operations: OperationClient = {
  call: (name, input) => Effect.runPromise(client.call(name, input)),
};
<TaskView view="episode-review" slug="my-show" id={episodeId} client={operations} />;
```

The UI exports controlled fields, upload/playback controls, marker editors, revision diffs, permission/readiness states and release controls. The registry is available from `@podstead/ui/registry` and `list_views`. Its component entries point to exported TypeScript props and describe states, sizing and accessibility. No component owns a credential.

```sh
podstead view episode-review --show my-show --episode EPISODE_ID
podstead view release-publish --show my-show --release RELEASE_ID
podstead view distribution --show my-show
```

`open_view` returns a standalone authenticated URL and MCP Apps resource. The seven views are `show-setup`, `episode-create`, `episode-review`, `release-publish`, `release-schedule`, `episode-correct` and `distribution`. Opened views never authorize a release automatically. The same React components power standalone and inline delivery; the host bridge returns compact results to the agent. In unsupported clients, use the returned browser URL. The registry is a catalog of shipped views, not a general visual builder.

The distribution view shows public feed readiness, official platform steps and local listing progress. Saving a status does not submit a feed. `distribution:write` is required to save; read-only clients can inspect the same view. See [distribution](distribution.md).

The registry also includes `design.rules` and `design.recipes`. Read these before composing a new view. They describe typography roles, spacing, action emphasis, progressive disclosure and mobile behavior; see the [UI guide](ui-design.md).
