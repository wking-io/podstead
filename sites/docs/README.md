# Podstead docs

Cloudflare Nimbus at https://podstead.wking.dev/docs/.

Read [the website guide](../README.md) for local development, production deployment, the unlisted onboarding endpoint, and verification.

Public content lives in `src/content/docs/`. Keep it plain, accurate, and ordered from first setup to common tasks, integrations, reference, and architecture. Link to logical routes such as `/start/install/`; Nimbus adds the `/docs/` base.

The upstream Nimbus UI lives in `vendor/nimbus/`, with its license and change notes. Podstead owns the content, branding, routes, styles, and build scripts. The production operation reference is generated from the application contracts during the build.
