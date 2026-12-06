# Podstead

Open-source podcast hosting that runs in the owner's Cloudflare account.

- CI is `.github/workflows/check.yml`. Pull requests run lint, the Node 24 tests and Chromium browser tests, each only when its paths change. Windows, the packed-package smoke test, Node 26, WebKit, visual screenshots, benchmarks and npm audit run only on a manual dispatch and before a release. The landing page and docs site run only when `website.yml` is dispatched by hand. Run the steps your change touches.
