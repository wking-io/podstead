# Podstead website

The landing page is at https://podstead.wking.dev/. Nimbus docs are at https://podstead.wking.dev/docs/.

## Build and deploy

From the repository root:

```sh
npm ci
npm --prefix sites ci
npm --prefix sites/landing ci
npm --prefix sites/docs ci
npx playwright install chromium webkit
npm --prefix sites run build
npm --prefix sites run check
npm --prefix sites run test:browser
npm --prefix sites run preview
npm --prefix sites run deploy
```

Run `npm --prefix sites run check:deploy` for a local deployment dry run. Authenticate deployment with `npx cf auth login` from `sites/`. The combined preview runs at http://localhost:4173; port 4190 is blocked by the local runtime's Fetch implementation.

The website is its own static Worker, `podstead-website`, with no podcast storage bindings. Production must use the combined build from `sites/scripts/build.mjs`; deploying the docs output at the origin root breaks its base paths.

## Update onboarding

Edit `landing/public/setup.md`. The copied prompt links to `/setup.md` on the current site and to the raw guide on GitHub. Merge guide changes to `main` and deploy the same revision so both copies agree.

The website uses a Worker Custom Domain. To serve the public guides to clients such as Python's default URL reader, set Browser Integrity Check to **Off** in a zone **Configuration Rule** with this expression:

```text
(http.host eq "podstead.wking.dev" and http.request.method in {"GET" "HEAD"} and (http.request.uri.path in {"/setup.md" "/llm.txt" "/llms.txt"} or starts_with(http.request.uri.path, "/docs/")))
```

The rule applies at the Cloudflare edge before the Worker serves the files. Verify with `python3 -c "from urllib.request import urlopen; print(urlopen('https://podstead.wking.dev/setup.md').status)"` and a linked `/docs/` Markdown page. [Cloudflare error 1010](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1010/)

The guide is **unlisted, not authenticated**. It contains general instructions, never secrets. Its noindex header and exclusion from navigation and search are discovery controls, not access controls.

## Update docs

Edit `docs/src/content/docs/`. Keep one task per guide, show commands that work, and use the user's task context instead of repeated explanations. The shipped MCP chooses reviewed views with context; it does not execute arbitrary generated interfaces.

The operation reference is generated from the application contracts by `docs/scripts/generate-reference.mjs`; edit those, not its output. Review desktop and phone layouts when changing shared components.

The docs dependency overrides fix upstream build-tool advisories. A guarded patch adapts Nimbus 0.20.1 to cross-spawn 8; see `docs/vendor/nimbus/UPSTREAM.md` before updating either package.
