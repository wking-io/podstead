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

`cloudflare.config.ts` defines the Worker; The Cloudflare Vite plugin packages the combined assets for `cf deploy`. Run `npm --prefix sites run check:deploy` for a local deployment dry run. Authenticate deployment with `npx cf auth login` from `sites/`.

The combined preview runs at http://localhost:4173. Port 4190 is blocked by the new local runtime’s Fetch implementation.

The website has its own static Worker, `podstead-website`. It has no podcast storage bindings. The existing landing preview remains separate.

`sites/scripts/build.mjs` builds both sites, mounts the docs at `/docs/`, and merges response headers. Production must use this combined build; deploying the docs output at the origin root breaks its base paths. The landing preview's blanket `noindex` header is intentionally replaced for the public website.

## Update onboarding

Edit `landing/public/setup.md`. The copied prompt links to `/setup.md` on the current site and to the raw guide on GitHub. Merge guide changes to `main` and deploy the same revision so both copies agree.

The website uses a Worker Custom Domain. To serve the public guides to clients such as Python's default URL reader, set Browser Integrity Check to **Off** in a zone **Configuration Rule** with this expression:

```text
(http.host eq "podstead.wking.dev" and http.request.method in {"GET" "HEAD"} and (http.request.uri.path in {"/setup.md" "/llm.txt" "/llms.txt"} or starts_with(http.request.uri.path, "/docs/")))
```

The rule applies at the Cloudflare edge before the Worker serves the files. Verify with `python3 -c "from urllib.request import urlopen; print(urlopen('https://podstead.wking.dev/setup.md').status)"` and a linked `/docs/` Markdown page. [Cloudflare error 1010](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1010/)

This guide is **unlisted, not authenticated**. It contains general instructions, never secrets. It is excluded from public navigation, docs collections, Pagefind, and sitemaps. Agents can find its link in `/llms.txt` and `/docs/llms.txt`; `/llm.txt` redirects to the standard plural URL. Production serves `X-Robots-Tag: noindex, nofollow` and `Cache-Control: no-cache`. Crawlers can fetch it to read the noindex header. These are discovery controls, not access controls.

## Update docs

Edit `docs/src/content/docs/`. Use logical paths such as `/start/install/` in Markdown links; Nimbus adds `/docs/`. Keep one task per guide, show commands that work, and use the user's task context instead of repeated explanations.

The build generates `reference/operations.mdx` and `public/operations.json` from the application contracts. Edit those contracts or `docs/scripts/generate-reference.mjs`, not the generated files.

Nimbus publishes HTML, Markdown, section indexes, `llms.txt`, and `llms-full.txt`. Keep task-view documentation clear: the shipped MCP chooses reviewed views with context; it does not execute arbitrary generated interfaces.

Run the production build before checking search or links. The website checks cover base paths, local links, the generated operation schemas, and exclusion of onboarding from discovery. Review desktop and phone layouts when changing shared components.

The docs dependency overrides fix upstream build-tool advisories. The guarded patch runs after install and before the docs build to adapt Nimbus 0.20.1 to cross-spawn 8; see `docs/vendor/nimbus/UPSTREAM.md` before updating either package.
