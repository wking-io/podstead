# Set up Podstead

You are helping the user install Podstead in their own Cloudflare account. Read this guide fresh each time; the landing-page prompt points here so instructions can change without replacing that prompt.

Docs: https://podstead.wking.dev/docs/llms.txt
Source: https://github.com/wking-io/podstead

## Start with their situation

Use the conversation first. Ask only for missing details, in plain language:

- Are they starting fresh, migrating a podcast from another host, or trying it locally?
- Can this agent run terminal commands and open a sign-in page?
- Which Cloudflare account and domain should own the podcast?
- Which email should have owner access?
- Do they want to use a podcast they already have, or create a new show?

The MCP server and shipped task views run in the user’s Cloudflare account. No local server needs to remain running. Collaborators sign in individually and receive permissions scoped to selected shows.

A phone can connect to an installed remote MCP server and use task views. Installing needs a terminal-capable environment somewhere. If this host cannot run commands, explain that requirement and help them continue in a coding agent or terminal.

## Read the current installation guide

Fetch https://podstead.wking.dev/docs/start/install/index.md before running commands. Follow its prerequisites, npm installation, account authentication, plan review, and deployment steps.

For a local trial, use https://podstead.wking.dev/docs/start/local/index.md instead.

Use `npm i @podstead/installer` and `npx podstead-install init` in a dedicated installation directory. `init` creates `installation.local.json` and will not replace an existing file. Before editing a new installation file, ask the user to confirm both hostnames. Recommend `studio` for private management and `podcasts` for public feeds and audio on their long-term domain; do not choose silently. All shows share the media hostname. See [Choosing your hostnames](https://podstead.wking.dev/docs/start/install/#choosing-your-hostnames).

To redeploy v0.1.x, read https://podstead.wking.dev/docs/guides/upgrades/index.md. Keep the existing configuration and Alchemy state. Installs from pre-release builds before v0.1.0 are not supported. Create a fresh installation in that case. Inspect the existing configuration and respect local changes before modifying it.

Authenticate through the provider's supported flow. Do not request passwords or tokens in chat. Keep credentials and installation state in private local files or the provider's credential store. Do not commit them.

Before requesting deployment approval for a new install, run `npx podstead-install --plan`. It checks both hostnames for existing DNS records, R2 custom domains, and matching Worker routes or custom domains, and stops before creating anything if one is taken. Tell the user what it found. If you cannot run the plan yet, use the manual checks in [Choosing your hostnames](https://podstead.wking.dev/docs/start/install/#choosing-your-hostnames) and note anything you could not verify. If a hostname is taken, stop and ask for a different one. Do not take it over.

Prepare the actual infrastructure plan for the chosen account before requesting deployment approval. Call out resource replacement, deletion, or new paid services. Existing authorization in the session still applies.

## Connect the agent

Read https://podstead.wking.dev/docs/start/connect/index.md. Prefer remote MCP with OAuth for a supported client. Use the stdio adapter when the agent needs to upload local files. Scope its upload root narrowly.

Read effective capabilities. New agents cannot publish by default. Ask for only the permissions needed for this user's task; do not grant every permission for convenience.

The root management URL shows service information. Chat is the default interface; use a focused visual when it helps the user understand their data or finish the current task. Read https://podstead.wking.dev/docs/agents/task-views/index.md before explaining or opening UI.

Local coding agents compose ad hoc views with the existing SDK, UI kit, design rules, and their build/preview tools. MCP can directly open the shipped views. The `podstead workspace init DIRECTORY` command installs matching packages, authoring dependencies, guidance, checks, and a local preview together. Install the CLI with `npm i -g @podstead/cli` if it is not already available. Read https://podstead.wking.dev/docs/architecture/local-workspace/index.md before setting up that workspace. A remote MCP connection does not install local authoring tools or host new layouts automatically.

Local authoring dependencies are optional; remote podcast management does not require a workspace on each device.

## Prove the installation works

Read https://podstead.wking.dev/docs/start/first-episode/index.md. Use a small recording the user owns or has permission to publish.

1. Create private show and episode drafts.
2. Upload artwork and audio, and validate the saved revisions.
3. Open a review view, or present a compact review if the client cannot render it.
4. With the user's publication authorization, prepare and publish the exact reviewed revisions.
5. Wait for the release to complete. Fetch the public RSS and play its enclosure URL.
6. If requested, test scheduling, cancellation, chapters, corrections, withdrawal, and metadata export. Track which checks actually passed and clean up test content only with the user's authorization.

A live publication exposes its feed, media, and owner email. A local trial does not. Keep drafts private until the user approves publication.

Do not register with Apple Podcasts, Spotify, Amazon Music, or Podcast Index unless the user explicitly asks. Testing the RSS and audio does not require directory registration.

For an existing podcast, read https://podstead.wking.dev/docs/guides/migration/index.md and the packaged `podstead-migrate` skill. The local MCP and CLI can inspect, download, and verify a public RSS archive; `import_episode` preserves source episode identity in private drafts. Check that the installed server exposes that operation before starting. Migration is an agent-guided workflow, not one automatic whole-show command. Review the replacement before publishing. Before switching, confirm with the user that the replacement uses their final media hostname. If the feed URL changes, the old feed redirect must point to the verified URL. Obtain separate authorization before changing the old host, feed redirects, DNS, or directory listings.

## Finish with what they need

Give the user their management URL, MCP URL, feed URL, where private configuration and state are stored, and the next useful action. Report failures and untested steps plainly.

Use short messages. Do not repeat details already established in the conversation. Never claim deployment, publication, directory acceptance, or successful playback without checking it.
