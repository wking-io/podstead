# Set up your podcast with Podstead

This guide is for you and your coding agent. Podstead is open-source podcast hosting in your own Cloudflare account. The repository and commands below are the source of truth; the CLI and SDK currently retain the R2cast package names.

Repository: https://github.com/wking-io/podstead

## 1. Pick your agent

- **Codex, Claude Code, Gemini CLI, or another terminal agent:** paste the prompt from the landing page into a session with access to a local project folder. Ask the agent to read this guide, clone the repository if needed, and follow its `AGENTS.md` and installation documentation.
- **Cursor or another editor agent:** open a local project folder, paste the prompt into the agent chat, and use its terminal integration for the same setup commands.
- **A chat-only agent:** it can help review the configuration, but installation needs a terminal-capable environment. After installation, an OAuth-capable MCP client can connect to the service.

Ask for missing setup details before creating infrastructure: the target Cloudflare account, DNS zone, control-plane hostname, media hostname, existing Zero Trust team domain, and owner email. Ask whether this is a fresh installation or an existing one to adopt. Do not put credentials in chat or committed files.

## 2. Download and build

Use Node.js 24.11.1 or newer and npm. The packages are not yet published to npm; build from source.

```sh
git clone https://github.com/wking-io/podstead.git
cd podstead
npm ci
npm run build
```

If a checkout already exists, inspect it first and preserve local changes. Read `README.md`, `docs/install.md`, and `docs/headless.md` in that checkout before continuing.

For a local-only trial:

```sh
npm run setup -- --local
npm run dev
```

The local owner API works on loopback. The root URL is service discovery; focused task views are available through the CLI and MCP.

## 3. Configure your own hosting

Follow the full installation guide:
https://github.com/wking-io/podstead/blob/main/docs/install.md

Prerequisites include a Cloudflare account with R2 enabled, a DNS zone, an existing Zero Trust organization, and authentication for the intended account using Alchemy's profile workflow or supported environment credentials.

```sh
cp infra/installation.example.json installation.local.json
```

Fill in the configuration with the owner's account and domain details. Use distinct public/private buckets and distinct control-plane/media hostnames. For an existing installation, follow the guide's adoption procedure and preserve resource identity and state.

```sh
npm run infra:validate -- --file installation.local.json
npm run infra:plan -- --file installation.local.json
```

Show the owner the concrete plan and relevant provider costs before applying it. Stop on unexpected deletions or replacement of existing storage. Once the owner authorizes the plan:

```sh
npm run deploy -- --file installation.local.json
```

Retain the checkout, installation configuration, and Alchemy state for future upgrades. Verify DNS/TLS, sign-in, and the returned health checks.

## 4. Connect an agent

Read the MCP guide for the exact current configuration:
https://github.com/wking-io/podstead/blob/main/docs/mcp.md

**Remote OAuth:** add `https://YOUR_CONTROL_PLANE_HOST/mcp` to a client supporting remote MCP with OAuth. Sign in through the owner's Access flow and choose the permitted shows and scopes. Publishing and scheduling are explicit permissions.

**Local stdio:** for a source checkout, configure your agent's MCP integration with the following command and arguments. Use your client's configuration interface; configuration file locations differ by client.

```json
{
  "mcpServers": {
    "podstead": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/podstead/packages/cli/dist/main.js", "mcp", "--stdio"],
      "env": {
        "R2CAST_URL": "https://YOUR_CONTROL_PLANE_HOST",
        "R2CAST_MCP_TOKEN_FILE": "/ABSOLUTE/PRIVATE/agent.local.json",
        "R2CAST_UPLOAD_ROOT": "/ABSOLUTE/PATH/finished-media"
      }
    }
  }
}
```

Replace every placeholder. Use a scoped agent credential created by the owner, never the Cloudflare provisioning credentials or a human Access session. A client can also use the CLI directly; inspect `node packages/cli/dist/main.js --help` for available commands.

## 5. Make it your show

Follow the headless workflow guide:
https://github.com/wking-io/podstead/blob/main/docs/headless.md

Collect the show's title, description, slug, author, artwork, and finished episode media. Create a show and save a draft episode. Review the draft, prepare a release, and publish only with the owner's explicit authorization and the required grant. Verify the released RSS and media URLs before submitting the feed to listening directories.

Podstead hosts finished media; recording, editing, and transcoding happen in your existing audio tools.
