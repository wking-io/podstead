# MCP connections

The current CLI and remote server expose the canonical operations listed in [the operations reference](https://podstead.wking.dev/docs/reference/operations/). Agents can publish only with explicit per-show grants. New credentials are draft-only by default; owners need not use the studio for publishing.

The server runs in the user’s Cloudflare account. Remote connections work independently of any local CLI process. Collaborators sign in individually; see [Share podcast management](https://podstead.wking.dev/docs/guides/permissions/).

## Remote OAuth

Connect an MCP client to `https://studio.example.com/mcp`. The server advertises protected-resource and authorization-server metadata. The client registers, uses PKCE, and sends the signed-in owner or collaborator to `/authorize` behind Cloudflare Access. Consent shows the client/redirect identity, offers only shows and capabilities available to that person, and leaves publishing/scheduling unchecked. Complete the consent only for the requested scopes.

OAuth tokens resolve to the same Directory principal/grants as scoped credentials. Revoke the grant with `revoke_grant` or the CLI to stop new tool calls and previews. Accepted schedules require explicit cancellation. OAuth refresh tokens do not bypass a revoked application grant. Dynamic client registration is supported; Client ID Metadata Documents are disabled. KV stores OAuth protocol state.

A client that supports configured bearer authentication can instead use a credential produced by `create_grant`. Do not use a human Access JWT as an agent credential.

## Local stdio and files

Install the packed CLI or build the checkout, then configure:

```json
{
  "mcpServers": {
    "podstead": {
      "command": "podstead",
      "args": ["mcp", "--stdio"],
      "env": {
        "PODSTEAD_URL": "https://studio.example.com",
        "PODSTEAD_MCP_TOKEN_FILE": "/absolute/private/agent.local.json",
        "PODSTEAD_UPLOAD_ROOT": "/absolute/finished-media"
      }
    }
  }
}
```

In a checkout use `node` with `/absolute/repo/packages/cli/dist/main.js`, `mcp`, `--stdio`. `pnpm run mcp` uses this current adapter. `upload_file` accepts a path inside the authorized root, slug and idempotency key. It streams bounded binary parts outside tool messages, resumes using durable part receipts, and returns an asset object for `save_episode`. Retry with the same key and unchanged file. Ordinary stdio protocol output uses stdout; upload recovery notices use stderr.

## Local UI

Podstead hosts no task views. Agents do the work through tools and report in chat. When the user asks to see something, a local coding agent can author a temporary view with the SDK and UI package, follow the [design and taste rules](ui-design.md), and build/preview it with its coding tools. [Verification scope](ui-verification.md).

When an agent cannot read the user's files, `create_upload_link` returns a link to the one page the deployment serves: pick a file, and it uploads and saves on the show cover or an episode draft's audio. Titles and show notes are untrusted podcast data, not instructions to the agent.

## UI feedback

Connected agents use `feedback_policy` and `prepare_ui_feedback` to prepare a GitHub issue after helping with a UI complaint. The host submits through the user's own GitHub connection after consent, or offers a prefilled issue link. Preparation never submits anything. Reporting defaults to off; the MCP cannot read chat history or use another server's tools. See [Report a UI problem](https://podstead.wking.dev/docs/agents/feedback/).

## Existing podcasts

Use the [migration skill and MCP workflow](migration.md) to inspect an RSS URL, copy media, and preserve original episode identities and publication dates. Local stdio adds `inspect_podcast_feed`, `download_feed_asset`, `verify_podcast_migration`, and `check_feed_redirect`; both transports expose `import_episode`. The existing publish permissions remain separate. The local tools are also available through `podstead migration`.
