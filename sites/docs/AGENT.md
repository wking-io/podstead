# Working on Podstead docs

Read `README.md` and `../README.md` first. The canonical origin is `https://podstead.wking.dev`; the docs base is `/docs`.

- Write plain language. Explain the task before the mechanism. Use exact operation names and commands from the current code.
- Keep shipped task views separate from custom UI composition. Opening a view grants no permission and publishes nothing.
- The onboarding guide lives in `../landing/public/setup.md`. It is unlisted, not authenticated. Keep it out of documentation collections, human navigation, search, and sitemaps. Link it from the main `llms.txt` agent index.
- Nimbus UI source is tracked in `vendor/nimbus/`. Read its `UPSTREAM.md` before changing or updating it. Keep its license.
- Do not add code comments. Use clear names and small functions.
- Run the combined website build, website checks, and browser tests documented in `../README.md`. Confirm actual response headers for Markdown and onboarding.
- Keep `AgentDirective` and `WebMCP` in the shared layout. Public docs need HTML, Markdown, and agent indexes from the same source.
- Do not hand-edit generated `public/operations.json` or `reference/operations.mdx`.
