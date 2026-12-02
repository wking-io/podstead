# Install Podstead with Alchemy

Alchemy 2.0.0-beta.87 owns the production lifecycle. `setup`, `deploy`, `infra:plan`, and the packed CLI use the same stack and identity checks. `--validate` checks local configuration only; `--plan` asks Alchemy for an account-specific plan. The first release supports fresh installations. Pre-release installations are disposable development data; legacy adoption and upgrades are outside the launch scope.

## Prerequisites and configuration

Use Node.js 24.22+ (24.x) or 26.12+ (26.x). Enable R2, configure the DNS zone and establish a Cloudflare Zero Trust organization. This implementation deliberately requires its existing `teamDomain`; it does not create an organization or enable billing. Authenticate Alchemy for the intended Cloudflare account using its profile workflow (`alchemy profile create`, `alchemy profile edit`, and `alchemy profile --help`), or its supported environment credentials. The selected account must own the configured zone. See [Alchemy getting started](https://alchemy.run/getting-started/) and the installed CLI help for profile configuration.

The provisioning identity needs Workers scripts/routes, R2 storage, Workers KV, Access applications/policies, DNS/zone access, and identity-provider permission if creating email PIN login. Scope it to the intended account/zone. Keep secrets in Alchemy's profile/secret mechanism or private environment files; the installation JSON is configuration, not a secret store.

```sh
npm ci
npm run build
cp infra/installation.example.json installation.local.json
```

Fill in `name`, `stage`, `studioHost`, `mediaHost`, `teamDomain`, `ownerEmail`, `publicBucket`, `privateBucket`, and `createEmailIdentityProvider`. `studioHost` is the retained configuration name for the control-plane host; it does not enable a permanent dashboard. The two hosts and two buckets must differ. Public pages are a per-show option and default off. Reuse existing identity providers by leaving `createEmailIdentityProvider` false.

```sh
npm run infra:validate -- --file installation.local.json
npm run infra:plan -- --file installation.local.json
npm run deploy -- --file installation.local.json
```

Inspect the plan before applying. Alchemy performs the apply confirmation; `--yes` accepts it for an already reviewed noninteractive apply. `--no-input` prevents prompts. Both flags concern infrastructure only, never publishing authority. The equivalent packed command is `podstead install --plan --file installation.local.json`, followed by `podstead install --file installation.local.json`.

After apply, the wrapper checks public MCP discovery and protection of the owner route. It reports failed health checks without deleting resources or state. Verify DNS/TLS and sign in before creating agent grants. A successful live smoke test should also upload, publish and fetch a real enclosure; this requires an explicitly selected test account/stage.

## Resources and authentication

The stack declares:

- Two protected R2 buckets; public media custom domain, TLS 1.2, read/range CORS; incomplete private multipart uploads expire after a day. Completed originals are retained.
- A protected KV namespace for OAuth registrations, grants/tokens and protocol state. Application permission grants remain in the Directory DO.
- A protected Worker with explicit production name, control-plane domain, SQLite `DIRECTORY`/`PODCASTS` bindings, R2 and OAuth bindings. Only on-demand task UI assets are deployed; the root returns machine-readable service discovery. `workers.dev` and preview URLs are disabled.
- An owner Access application restricted to the configured owner on fresh installations, and a protocol application allowing OAuth/scoped requests to reach the Worker. Protocol paths are authenticated inside the Worker. Owner consent and standalone task views remain behind Access.
- Optional email PIN identity provider; existing organization/login policy is otherwise retained.

There are no queues, D1 databases, cron scans or always-on application servers. Costs depend on account plans, R2 storage/operations, Worker/DO requests and storage, and OAuth KV usage. Review the actual provider plan and [Cloudflare pricing](https://www.cloudflare.com/plans/developer-platform/) before applying. Retaining private originals plus public copies increases storage.

## Pre-release installations

Create a fresh installation for launch. There is no supported upgrade or adoption path from unreleased R2cast/Podstead environments; the installer rejects `adopt: true` before planning or applying resources.

Identify the exact development resources before a reset. The installer does not delete existing buckets, feeds, or deployment state automatically. Any retained test content must be exported before those identified resources are wiped. Importing a podcast from another host is a separate supported workflow; see [migration](migration.md).

## State, locking and recovery

Alchemy uses its filesystem state backend under `.alchemy/state`. Keep the installation's original working directory, stack name and stage for upgrades; changing any of these can select a different state. The wrapper takes an exclusive `.r2cast/install.lock` before plan/apply. This lock covers cooperating processes on one filesystem, not multiple machines. Use a single deployment checkout or an external CI concurrency lock; do not run raw Alchemy concurrently with the wrapper.

`.alchemy/`, `.r2cast/`, credentials, installation-local files and generated output are ignored by Git. Restrict filesystem access and back up state in private encrypted storage. The wrapper writes locks with mode 0600. The local backend writes state atomically; it is not a distributed lock or automatic encrypted backup. Never commit state: it can contain account/resource configuration and sensitive provider data.

After a crash, verify that the original process has stopped before removing a stale lock. Restore the matching state and configuration backup, rerun plan, and inspect drift before apply. Do not delete state to force a fresh install. `protect()` means routine removal cannot silently delete user storage; teardown requires a separate reviewed data-retention decision and is not exposed by this CLI.

For subsequent deployments of a fresh installation, retain its state/configuration, inspect `infra:plan`, and deploy only the reviewed changes. Future released-version upgrades need their own qualification. See [operations](operations.md) for recovery boundaries.
