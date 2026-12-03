# Nimbus UI source

Source: https://github.com/cloudflare/nimbus

Imported by `@cloudflare/create-nimbus-docs` with Nimbus 0.20.1 and templates-v0.9.1. MIT license in `LICENSE`.

Nimbus supplies its components and layouts as source. This directory preserves that upstream implementation, separate from Podstead content, branding, routes, and build scripts. Astro type-checks it and the website browser checks exercise it. The repository's application-specific lint policy excludes this vendored code, as it does the other imported tooling; it remains covered by the documentation build and type checks.

Local changes: remove code comments, normalize formatting, adjust imports to this directory, and keep the Podstead header, logo, fonts, and agent directives in the layouts. Mobile table-of-contents code guards the final heading before reading it. Nimbus updates need review of these changes and browser verification.

Use `nimbus.json` to track the upstream release. Review upstream changes before replacing files. Do not edit the release baseline just to silence an upgrade check.

## Build dependency compatibility

The pinned Nimbus release calls the CommonJS function export from cross-spawn 7. [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) is fixed in cross-spawn 7.1.0 as well as 8. The override uses cross-spawn 8, which exports named functions. `scripts/patch-nimbus.mjs` updates that one import after installation and before each docs build, including after an install with scripts disabled. It fails on an unexpected upstream change. Remove the patch when the pinned release includes [Nimbus PR #446](https://github.com/cloudflare/nimbus/pull/446). The package overrides also patch ws and fflate; `npm audit` must remain clean. Verify a fresh install, the Pagefind index, and search after dependency changes.
