# Podstead v0.1 release readiness

The release target is the user-owned remote MCP server, individual collaborator sign-ins, focused task views and one combined marketing/docs Worker. A local authoring workspace is optional.

## Gates for the release commit

- Build, strict type checks, lint, UI guardrails, Worker tests, installer/storage/package-consumer tests, browser behavior and reviewed visual comparisons pass on the declared Node version.
- A fresh Cloudflare account deployment verifies DNS/TLS, Access identity, owner setup and collaborator sign-in. An unlisted sign-in has no access. Cross-show requests and permission escalation fail. Membership revocation stops delegated OAuth calls, uploads and previews.
- Publication, scheduling, cancellation, corrections and withdrawal preserve frozen revisions and media identities. Accepted schedules require explicit cancellation after access revocation.
- The combined website serves landing at `/` and docs at `/docs/` from one Worker. Built links, Markdown, search, operation schemas and onboarding resolve at the production paths.
- Package publication, deployment and documentation use the same reviewed version. Source-built packages currently use version 0.1.0; npm publication is a separate release action.
- Backups cover metadata, media and installation state, with an actual recovery rehearsal and an identified maintainer.
- External RSS import is tested independently, including full-archive comparison and cutover authorization.
- Social metadata, OG image and OG video are reviewed on the release site. Deleted experiments are not release artifacts.

## Explicit limits

This pre-release does not preserve earlier experimental APIs or storage. Start v0.1 with fresh resources. The importer moves supported external podcast feeds; it is not a previous-installation converter.

Local automated checks cannot certify live account configuration, arbitrary MCP clients, provider approval or npm publication. Record the actual commit, environment, commands, results and any remaining blockers for each release. Existing historical review reports remain available in Git history.
