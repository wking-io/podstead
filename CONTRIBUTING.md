# Contributing

Use Node.js 24.22.0+ LTS or 26.12.0+. Run `npm ci` and `npm run setup -- --local`, then `npm run build` and `npm run dev`. Cloudflare commands use `cf` and `apps/worker/cloudflare.config.ts`, with the Cloudflare Vite plugin. All local state is in `.cloudflare/state/`; no Cloudflare account is needed. The local bindings and settings come from `packages/installer/src/local-worker.ts`, which `podstead-install dev` also uses for the packaged worker, so change them there.

Before submitting changes:

```sh
npm run format
npm run lint
npm run types
npm run build
npm run check
npm run test:storage
npm test
npm run test:installer
npm run test:packages
npm run test:consumer
npm run dry-run
```

For UI or upload changes, install Chromium and WebKit with `npx playwright install chromium webkit`, then run `npm run check:ui`, `npm run test:browser` and `npm run test:visual`. Follow [the visual verification workflow](docs/ui-verification.md) before changing screenshot references. The browser, visual and benchmark suites each start an isolated local server on a free port, so parallel worktrees do not collide. Set `PODSTEAD_BROWSER_PORT` to choose the port. The browser suite persists its state under `.cloudflare/browser-tests/`.

Keep public listening requests independent of the studio Worker. Add a regression test when changing publication order, scheduling, authentication, upload completion, or episode identity. Preserve GUIDs and immutable enclosure URLs. Do not add a paid service or an always-running job without explaining the cost and failure behavior.

The project uses MIT licensing. Never include account credentials, development keys, production configuration, or real podcast media in a contribution.

The repository uses npm workspaces with one root lockfile. The Worker entry remains in
`src/` during migration. Its SQLite revision-history adapter lives in `apps/worker/storage/`.
Run `npm run test:storage` for the socket-free SQLite migration tests.

On first access, versioned migrations preserve working history and reconcile released
metadata against the existing public feed. Publication reads only immutable references
from a frozen release generation. See `docs/operations.md` for rollback boundaries;
deploying the old mutable publisher over new data is not a safe rollback.

Oxlint enforces every vendored anti-slop and Effect rule as an error, including a function complexity limit of 12. Run `npm run lint:fix` for spacing fixes, then `npm run format` and `npm run lint`. Do not add suppressions or widen types to bypass a finding. Plugin provenance and the unchanged source snapshot are recorded in [tools/oxlint/anti-slop/UPSTREAM.md](tools/oxlint/anti-slop/UPSTREAM.md).

`npm run dry-run` builds the packages and validates the Worker with `cf deploy --dry-run`. Production podcast installation still uses Alchemy through `npm run deploy`; website deployments use `cf`. Existing `.wrangler/` development data is left in place, but the new local runtime starts with separate `.cloudflare/state/` storage.
