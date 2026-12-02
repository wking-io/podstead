# MCP connections

The current CLI and remote server expose the canonical operations described in [headless workflows](headless.md). Agents can publish only with explicit per-show grants. New credentials are draft-only by default; owners need not use the studio for publishing.

## Remote OAuth

Connect an MCP client to `https://studio.example.com/mcp`. The server advertises protected-resource and authorization-server metadata. The client registers, uses PKCE, and sends the owner to `/authorize` behind Cloudflare Access. Consent shows the client/redirect identity, asks which shows it may access, and leaves publishing/scheduling unchecked. Complete the consent only for the requested scopes.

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

In a checkout use `node` with `/absolute/repo/packages/cli/dist/main.js`, `mcp`, `--stdio`. `npm run mcp` uses this current adapter. `upload_file` accepts a path inside the authorized root, slug and idempotency key. It streams bounded binary parts outside tool messages, resumes using durable part receipts, and returns an asset object for `save_episode`. Retry with the same key and unchanged file. Ordinary stdio protocol output uses stdout; upload recovery notices use stderr.

The legacy `scripts/mcp.mjs` adapter remains for older generated configurations. It supports only its original draft workflow and `upload_episode`; `prepare_episode_upload` and `submit_episode_draft` remain on the remote server. Its legacy installation key never grants publication. Adopted external Worker secrets and legacy Access upload policies can remain during transition. Fresh Alchemy installations use OAuth or scoped credentials.

## Task views

Local coding agents can also author ad hoc views with the SDK and UI package, follow the [design and taste rules](ui-design.md), and build/preview them with their coding tools. The catalog below describes views the MCP server can open directly; it does not limit local composition or automatically host its output. [Verification scope](ui-verification.md).

Standard create/read/edit tools return structured results without UI metadata. `list_views` describes seven task views and exported components. Explicit `open_view` returns its context, `ui://r2cast/task-v1.html`, and a browser fallback URL. Supported hosts load the packaged inline resource and use the MCP Apps bridge to call authorized tools. Local stdio includes the same resource. No privileged credential is placed in the HTML or model context. Unsupported hosts can follow the authenticated browser URL.

Opening a view does not authorize anything. Publish/schedule views require both a prepared release and the corresponding grant. The bridge returns compact action results; all operations also work with task UI unavailable. Titles and show notes are untrusted podcast data, not instructions to the agent.

## UI feedback

Connected agents use `feedback_policy` and `prepare_ui_feedback` to prepare a GitHub issue after helping with a UI complaint. The host submits through the user's own GitHub connection after consent, or offers a prefilled issue link. Preparation never submits anything. Reporting defaults to off; the MCP cannot read chat history or use another server's tools. See [GitHub setup and data boundaries](ui-feedback.md).

## Existing podcasts

Use the [migration skill and MCP workflow](migration.md) to inspect an RSS URL, copy media, and preserve original episode identities and publication dates. Local stdio adds `inspect_podcast_feed`, `download_feed_asset`, `verify_podcast_migration`, and `check_feed_redirect`; both transports expose `import_episode`. The existing publish permissions remain separate. The local tools are also available through `podstead migration`.
