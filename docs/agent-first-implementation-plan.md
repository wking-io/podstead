# Podstead v0.1 scope

Podstead is a user-owned Cloudflare deployment with a remote MCP server. The owner manages shows from supported clients on any device and shares selected shows with collaborators who sign in individually. A local workspace is optional for files, scripts and custom UI authoring.

## Boundaries

- Effect contracts define every operation, capability, input and output.
- One core implements private revision saves, exact release preparation, publication, scheduling, cancellation and corrections.
- Directory stores show discovery, collaborator memberships and delegated agent grants. Each Podcast object owns its own SQLite content and release history.
- Cloudflare Access verifies a person's identity. Only the configured owner email has installation authority. Collaborators and their OAuth connections are restricted to selected shows and capabilities.
- R2 serves public feeds and media directly; private uploads and previews remain authorized.
- Seven task views use one shared UI implementation through browser HTTP or MCP Apps. Opening a view never authorizes a release.
- The public landing page and docs share a single static Worker at `/` and `/docs/`.

## Release policy

Version 0.1 is a clean schema and API. Earlier experimental storage and interfaces have no conversion or compatibility path. External RSS import is a product feature: preserve episode GUIDs, original publication dates and supported metadata, and require explicit approval before publication or feed cutover.

Publishing, scheduling, withdrawal and distribution changes require explicit authority. Accepted schedules survive credential or membership revocation; cancel them explicitly. Request receipts and workflow state survive interruption, but do not bypass current authorization.

## Verification

Use [architecture](architecture.md), [workflow states](state-machines.md), [access](access.md), [installation](install.md) and [UI verification](ui-verification.md) as the current implementation guides. Build packages and the combined website, run strict typing, lint, Worker/storage/installer/package tests, browser and reviewed visual checks, and the affected state and storage benchmarks. Qualify a release with a fresh account deployment and real OAuth clients separately from local checks.

## Remaining release work

Publishing packages, production deployment, independent client qualification and backup/restore rehearsal require release-specific evidence. Local test success is not a claim that those steps happened. General generated-view hosting, audio editing/transcoding, analytics, monetization and private subscriber feeds are outside v0.1.
