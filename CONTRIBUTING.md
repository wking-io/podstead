# Contributing

Run `npm ci` and `npm run setup -- --local`, then `npm run build` and `npm run dev`. No Cloudflare account is needed. The local bindings come from `packages/installer/src/local-worker.ts`, which `podstead-install dev` also uses, so change them there.

Before submitting, run the steps in `.github/workflows/check.yml` that your change touches. UI and upload changes need `npx playwright install chromium webkit` first. Follow [the visual verification workflow](docs/ui-verification.md) before changing screenshot references.

Keep public listening requests independent of the studio Worker. Add a regression test when changing publication order, scheduling, authentication, upload completion, or episode identity. Preserve GUIDs and immutable enclosure URLs. Do not add a paid service or an always-running job without explaining the cost and failure behavior.

Never include account credentials, development keys, production configuration, or real podcast media in a contribution.
