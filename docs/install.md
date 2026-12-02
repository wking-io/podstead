# Deploy Podstead to your Cloudflare account

Podstead v0.1 uses a fresh installation schema and one Alchemy deployment path. The remote MCP server, authentication, task views and podcast state run in your Cloudflare account. You do not need a local server running to manage podcasts from another device.

## Prerequisites

Use the Node.js version declared in `package.json`, npm, Git, a Cloudflare account with R2 enabled, a DNS zone in that account and a Zero Trust team domain. Choose a management hostname, a separate public-media hostname and the owner's sign-in email.

```sh
npm ci
npm run build
cp infra/installation.example.json installation.local.json
```

Authenticate the installed Alchemy CLI for the intended account. `alchemy profile --help` describes its profile commands. Store credentials in its private credential store or supported environment variables.

Set `name`, `stage`, `controlHost`, `mediaHost`, `teamDomain`, `ownerEmail`, `publicBucket` and `privateBucket`. `controlHost` is the management host for MCP, API, sign-in and focused task views. Set `createEmailIdentityProvider: true`, or set it to false and supply `identityProviderIds`. Both hostnames and both buckets must be distinct.

```sh
npm run infra:validate -- --file installation.local.json
npm run infra:plan -- --file installation.local.json
npm run deploy -- --file installation.local.json
```

Validation checks local configuration. Planning uses the chosen account; review it before applying. The stack creates a Worker, Directory and Podcast SQLite Durable Objects, two R2 buckets, OAuth KV, Access applications and optionally an email PIN provider. It disables `workers.dev` and preview URLs, protects managed resources from accidental removal, and checks discovery and authenticated API protection after deployment.

## Connect and share

Add `https://YOUR_MANAGEMENT_HOST/mcp` to an OAuth-capable MCP client. Sign in as the configured owner and approve only the requested capabilities. Use an owner-authenticated CLI/API session and `add_collaborator` to give another email scoped access; share the same MCP URL and have them sign in individually. See [access](access.md).

The CLI and stdio adapter are optional conveniences for local files, scripting and development. They are not the hosted MCP server and need not run for remote connections. A remote client can upload through a task view's file picker.

## Deployment state

Keep `installation.local.json`, `.alchemy/state`, credentials and backups private. Repeated deployments of this version use the same stack name, stage and state. The local install lock prevents concurrent applies from the same filesystem. After interruption, confirm the prior process ended, preserve its state and inspect another plan.

There is no pre-v0.1 resource adoption, old API adapter or stored-data conversion path. Use a fresh deployment for this schema. External podcast RSS imports remain supported through the [migration workflow](migration.md).

## Website and docs

The public marketing site is a separate static deployment from each user's podcast installation. `sites/landing` serves `/` and `sites/docs` serves `/docs/` on the same `podstead-website` Worker at `podstead.wking.dev`. Build and deploy through `sites/`; see [the website guide](../sites/README.md). Documentation has no separate production Worker or domain.
