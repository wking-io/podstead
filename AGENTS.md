# Podstead

Open-source podcast hosting that runs in the owner's Cloudflare account.

- The repository uses pnpm (version pinned in `package.json` `packageManager`; `corepack enable pnpm`). Run `pnpm install`, then `pnpm run <script>`. Pass script arguments directly, without `--` (`pnpm run setup --local`). Add dependencies to the workspace package that imports them: pnpm does not hoist undeclared packages. End-user instructions keep `npm`/`npx`, since installers and workspaces run with npm.
- CI is `.github/workflows/check.yml`. Pull requests run lint, the Node 24 tests and Chromium browser tests, each only when its paths change. Windows, the packed-package smoke test, Node 26, WebKit, visual screenshots, benchmarks and the dependency audit run only on a manual dispatch and before a release. The landing page and docs site run only when `website.yml` is dispatched by hand. Run the steps your change touches.
- CI installs through `.github/actions/setup/action.yml`, which caches the pnpm store and installs only the app workspace (not `sites/`) unless a job asks for more. Playwright browsers are downloaded and cached only by jobs that run a browser, through `.github/actions/playwright/action.yml`.
