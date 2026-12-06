# Deploy Podstead to your Cloudflare account

Podstead v0.1 uses a fresh installation schema and one Alchemy deployment path. The remote MCP server, authentication, the upload page and podcast state run in your Cloudflare account. You do not need a local server running to manage podcasts from another device.

For an npm installation, follow the [public installation guide](https://podstead.wking.dev/docs/start/install/) to run `npx podstead-install`. The steps below are for contributors deploying from a checkout.

## Prerequisites

Use Node.js 24.22+ (24.x) or 26.12+ (26.x). Configure the DNS zone and establish a Cloudflare Zero Trust organization for its `teamDomain`. Check R2 in the target account. If activation is needed, an agent can [enable R2 with the Cloudflare CLI](https://podstead.wking.dev/docs/start/install/#enable-r2) with the owner's billing approval before running the installer.

Authenticate Alchemy for the intended Cloudflare account with `npx podstead-install login` (one device-code link with the permissions Podstead needs; add `--account-id` if the login sees several accounts), or with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. The selected account must own the configured zone. See [Alchemy getting started](https://alchemy.run/getting-started/) and the installed CLI help for profile configuration.

The provisioning identity needs Workers scripts/routes, R2 storage, Workers KV, Access applications/policies, DNS/zone access, and identity-provider permission if creating email PIN login. Scope it to the intended account/zone. Keep secrets in Alchemy's profile/secret mechanism or private environment files; the installation JSON is configuration, not a secret store.

```sh
pnpm install
pnpm run build
cp infra/installation.example.json installation.local.json
```

Authenticate for the intended account with `node packages/installer/dist/main.js login` from a built checkout, or with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Credentials stay in Alchemy's private credential store or the environment.

Set `name`, `stage`, `controlHost`, `mediaHost`, `teamDomain`, `ownerEmail`, `publicBucket` and `privateBucket`. Read [Choosing your hostnames](https://podstead.wking.dev/docs/start/install/#choosing-your-hostnames) before editing the example: use distinct, unused hostnames on a domain you plan to keep, such as `studio.example.com` for `controlHost` and `podcasts.example.com` for `mediaHost`. `infra:plan` and `deploy` check both for existing DNS records, R2 custom domains on buckets in every jurisdiction, and Worker routes or custom domains before creating anything, and stop with what uses a taken hostname. On an existing install they also stop if `mediaHost` or `controlHost` differs from the one in use, because the old address is removed with no redirect; pass `--confirm-media-host-change` or `--confirm-control-host-change` to move it anyway. All shows share `mediaHost`. Studio sign-in uses the account's Cloudflare identity provider when it exists (`cloudflareSignIn`, default on). Set `createEmailIdentityProvider: true` for email codes too, or supply `identityProviderIds`. Use distinct bucket names.

```sh
pnpm run infra:validate --file installation.local.json
pnpm run infra:plan --file installation.local.json
pnpm run deploy --file installation.local.json
```

Validation checks local configuration only. Planning uses the chosen account: it first checks that the domain of each hostname is in the account and that nothing else uses either hostname, then shows the plan. It recognizes this installation's own public bucket (`publicBucket`) and Worker (`name`), so re-running it on an existing install passes. Review the plan before applying. The stack creates a Worker, Directory and Podcast SQLite Durable Objects, two R2 buckets, OAuth KV, Access applications and optionally an email PIN provider. It disables `workers.dev` and preview URLs, protects managed resources from accidental removal, and checks discovery and authenticated API protection after deployment.

Inspect the plan before applying. Alchemy performs the apply confirmation; `--yes` accepts it for an already reviewed noninteractive apply. `--no-input` prevents prompts. Both flags concern infrastructure only, never publishing authority.

## Connect and share

Add `https://YOUR_MANAGEMENT_HOST/mcp` to an OAuth-capable MCP client. Sign in as the configured owner and approve only the requested capabilities. Use an owner-authenticated CLI/API session and `add_collaborator` to give another email scoped access; share the same MCP URL and have them sign in individually. See [Share podcast management](https://podstead.wking.dev/docs/guides/permissions/).

The CLI and stdio adapter are optional conveniences for local files, scripting and development. They are not the hosted MCP server and need not run for remote connections. A remote client can get a one-time upload link with `create_upload_link` and hand it to the user.

## Deployment state

Keep `installation.local.json`, `.alchemy/state`, credentials and backups private. Repeated deployments of this version use the same stack name, stage and state. The local install lock prevents concurrent applies from the same filesystem. After interruption, confirm the prior process ended, preserve its state and inspect another plan.

There is no pre-v0.1 resource adoption or old API adapter. Use a fresh deployment for this schema. Within v0.1, documents saved by an earlier deployment are upgraded to the current shape when read; see [Redeploy Podstead](https://podstead.wking.dev/docs/guides/upgrades/). External podcast RSS imports remain supported through the [migration workflow](migration.md).

## Website and docs

The public marketing site is a separate static deployment from each user's podcast installation. `sites/landing` serves `/` and `sites/docs` serves `/docs/` on the same `podstead-website` Worker at `podstead.wking.dev`. Build and deploy through `sites/`; see [Work on the docs](https://podstead.wking.dev/docs/contributing/#work-on-the-docs). Documentation has no separate production Worker or domain.

## State, locking and recovery

The example sets `"state": { "backend": "cloudflare" }` (with optional `accountId`, `domain`, and `workerName`). Podstead then keeps state in its own Worker named `<name>-state`, never the account's shared `alchemy-state-store`; an explicit `workerName` is used unchanged. Without a `state` setting, or with `"state": { "backend": "local" }`, Alchemy keeps state on disk under `.alchemy/state`. When using local state, keep the installation's original working directory, stack name and stage for upgrades; changing any of these can select a different state. The wrapper takes an exclusive `.podstead/install.lock` before plan/apply. This lock covers cooperating processes on one filesystem, not multiple machines. Use a single deployment checkout or an external CI concurrency lock; do not run raw Alchemy concurrently with the wrapper.

`.alchemy/`, `.podstead/`, credentials, installation-local files and generated output are ignored by Git. Restrict filesystem access and back up state in private encrypted storage. The wrapper writes locks with mode 0600. The local backend writes state atomically; it is not a distributed lock or automatic encrypted backup. Never commit state: it can contain account/resource configuration and sensitive provider data.

After a crash, verify that the original process has stopped before removing a stale lock. Restore the matching state and configuration backup, rerun plan, and inspect drift before apply. Do not delete state to force a fresh install. `protect()` means routine removal cannot silently delete user storage; teardown requires a separate reviewed data-retention decision and is not exposed by this CLI.

For subsequent deployments of a fresh installation, retain its state/configuration, inspect `infra:plan`, and deploy only the reviewed changes. Future released-version upgrades need their own qualification. See [Back up your podcast](https://podstead.wking.dev/docs/guides/backups/) for recovery boundaries.
