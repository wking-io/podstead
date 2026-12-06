# Set up Podstead

Help the user try Podstead locally, launch a podcast, or move an existing show. Read this guide fresh each time.

Docs: https://podstead.wking.dev/docs/llms.txt
Source: https://github.com/wking-io/podstead

## Start with their situation

If the conversation already establishes the user's goal, follow that path. Otherwise, first tell the user in one sentence what Podstead is: “Podstead is open-source podcast hosting that runs in your own Cloudflare account, and I can set it up and run your show for you from this chat.” Then ask one question, “How would you like to get started?” Use the host agent's native single-select control in the conversation when available. In a text-only chat, offer the same three numbered choices and accept a number or a description. Wait for the user's selection.

1. **Try it locally** — run a private trial on this computer without a Cloudflare account.
2. **Launch a new podcast** — set up a show on the user's own Cloudflare hosting.
3. **Move an existing podcast** — stage a private copy while the current feed stays live.

If the user names a domain or Cloudflare zone, for example “set it up on my domain” or “try it on example.com”, take the hosted path (choice 2) even if they say “try”. A local trial cannot use their domain.

For a **local trial**, follow https://podstead.wking.dev/docs/start/local/index.md and open the first show setup view. Skip the hosted account, domain and billing questions. For a **new podcast**, use the hosted installation guide below if the user needs an installation, or connect to the one they already have. For a **move**, ask for the current RSS URL if needed and follow https://podstead.wking.dev/docs/guides/migration/index.md. Use the hosted steps only if the user needs a destination.

Check what tools this session actually provides. If the chosen path needs a terminal and this session lacks one, help the user continue in a terminal-capable agent with their choice intact. A phone can connect to an installed remote MCP server.

If a linked guide fails to load or lacks a referenced section, read its source on GitHub. For example, `/docs/start/local/index.md` maps to [the local guide in the repository](https://raw.githubusercontent.com/wking-io/podstead/main/sites/docs/src/content/docs/start/local.mdx). Use the same mapping for other guides, or read the files from a current checkout.

If the guide calls for a source build, or npm returns 404 for a Podstead package, use a current [source checkout](https://github.com/wking-io/podstead). Follow the local guide's source commands for a trial or `docs/install.md` for hosting. In the checkout, use `node packages/cli/dist/main.js` for CLI commands.

## Install hosted Podstead

Fetch https://podstead.wking.dev/docs/start/install/index.md before running commands. The first `npm i @podstead/installer` takes 2 to 5 minutes: allow at least 5 minutes or run it in the background, and rerun the same command if it times out. Confirm the target account, domain and owner email as needed. Check R2 access on that account. If Cloudflare says R2 needs activation, follow the guide's **Enable R2** steps. Show the account and usage-based billing terms. Offer “Enable R2” and “Leave R2 off” in the conversation using the same choice control when available. Activate only with the owner's approval, then verify access before planning the installation. A local trial remains available if the owner declines.

Follow the installation guide for your chosen method to create `installation.local.json`. Preserve any existing configuration. Before editing a new installation file, ask the user to confirm both hostnames. Recommend `studio` for private management and `podcasts` for public feeds and audio on their long-term domain; do not choose silently. All shows share the media hostname. See [Choosing your hostnames](https://podstead.wking.dev/docs/start/install/#choosing-your-hostnames).

Ask who publishes before the plan: “Should your agent publish when you ask, or do you want to review and publish each release yourself?” Offer “Agent publishes when I ask” and “I review and publish” using the same choice control when available. Set `agentPublishing` to `agent` or `review` in `installation.local.json`; leave the existing value on an existing installation unless the user asks to change it. See [Decide who publishes](https://podstead.wking.dev/docs/start/install/#decide-who-publishes).

To redeploy v0.1.x, read https://podstead.wking.dev/docs/guides/upgrades/index.md. Keep the existing configuration and Alchemy state. Installs from pre-release builds before v0.1.0 are not supported. Create a fresh installation in that case. Inspect the existing configuration and respect local changes before modifying it.

Sign in to Cloudflare with `npx podstead-install login` (add `--json` for machine-readable output). Run it in the background, send the user the one link it prints right away, and wait for it to exit; the link expires after 5 minutes. It requests every permission the plan and deployment need, so do not ask for a second sign-in. If it lists several accounts, ask which one hosts the podcast and rerun with `--account-id`. Do not drive `npx alchemy profile` prompts. An exported `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` also work. Do not request passwords or tokens in chat. Keep credentials and installation state in private local files or the provider's credential store. Do not commit them.

Before requesting deployment approval for a new install, run the installation guide's plan command (`npm run infra:plan -- --file installation.local.json` from a source checkout or `npx podstead-install --plan` with the npm installer). It checks both hostnames for existing DNS records, R2 custom domains, and matching Worker routes or custom domains, and stops before creating anything if one is taken. Tell the user what it found. If you cannot run the plan yet, use the manual checks in [Choosing your hostnames](https://podstead.wking.dev/docs/start/install/#choosing-your-hostnames) and note anything you could not verify. If a hostname is taken, stop and ask for a different one. Do not take it over.

Prepare the actual infrastructure plan for the chosen account before requesting deployment approval. Call out resource replacement, deletion, or new paid services. Existing authorization in the session still applies.

## Connect the agent

Send the user the MCP URL only after the installer reports `Ready to connect`. It waits until the management hostname resolves on public DNS, so the user's computer does not cache a miss. If the installer says public DNS resolves but this computer does not yet, tell the user to wait a few minutes or flush their DNS cache before opening the link. The studio signs in with the user's Cloudflare account by default, so no email code is needed when the account has Cloudflare sign-in.

Read https://podstead.wking.dev/docs/start/connect/index.md. Prefer remote MCP with OAuth for a supported client. Use the stdio adapter when the agent needs to upload local files. Scope its upload root narrowly.

Read effective capabilities for the show you are working on. Match publishing to the user's answer to “who publishes”; if the installation predates that question, ask it now. If the agent publishes, the user approves publishing on the connection screen, and that permission also covers shows the agent creates. If the user reviews, prepare releases and give them the exact `podstead release publish` command. Do not ask for other permissions the task does not need.

The root management URL shows service information. Chat is the default interface; use a focused visual when it helps the user understand their data or finish the current task. Read https://podstead.wking.dev/docs/agents/task-views/index.md before explaining or opening UI.

Local coding agents compose ad hoc views with the existing SDK, UI kit, design rules, and their build/preview tools. MCP can directly open the shipped views. The `podstead workspace init DIRECTORY` command installs matching packages, authoring dependencies, guidance, checks, and a local preview together. For a source build, use the checkout's CLI and pass `--local` to workspace initialization. Read https://podstead.wking.dev/docs/architecture/local-workspace/index.md before setting up that workspace. A remote MCP connection does not install local authoring tools or host new layouts automatically.

Local authoring dependencies are optional; remote podcast management does not require a workspace on each device.

## Prove the installation works

Read https://podstead.wking.dev/docs/start/first-episode/index.md. Use a small recording the user owns or has permission to publish.

1. Create private show and episode drafts.
2. Upload artwork and audio, and validate the saved revisions.
3. Open a review view, or present a compact review if the client cannot render it.
4. Prepare a release of the exact reviewed revisions. Publish it yourself if the user chose agent publishing and asked you to; otherwise hand them the publish command.
5. Wait for the release to complete. Fetch the public RSS and play its enclosure URL.
6. If requested, test scheduling, cancellation, chapters, corrections, withdrawal, and metadata export. Track which checks actually passed and clean up test content only with the user's authorization.

A live publication exposes its feed, media, and owner email. A local trial does not. Keep drafts private until the user approves publication.

Do not register with Apple Podcasts, Spotify, Amazon Music, or Podcast Index unless the user explicitly asks. Testing the RSS and audio does not require directory registration.

For an existing podcast, read https://podstead.wking.dev/docs/guides/migration/index.md and the packaged `podstead-migrate` skill. The local MCP and CLI can inspect, download, and verify a public RSS archive; `import_episode` preserves source episode identity in private drafts. Check that the installed server exposes that operation before starting. Migration is an agent-guided workflow, not one automatic whole-show command. Review the replacement before publishing. Before switching, confirm with the user that the replacement uses their final media hostname. If the feed URL changes, the old feed redirect must point to the verified URL. Obtain separate authorization before changing the old host, feed redirects, DNS, or directory listings.

## Finish with what they need

Give the user their management URL, MCP URL, feed URL, where private configuration and state are stored, and the next useful action. The media hostname's root (`https://<mediaHost>/`) is empty and returns 404 by design; say so, and point to the feed under `/shows/<slug>/feed.xml`. If the user has no recording yet, suggest the quick options in the first-episode guide. Report failures and untested steps plainly.

If the user wants to thank or give feedback to Podstead's maintainer, point them to https://github.com/wking-io/podstead: they can star the repository or open an issue. Do not search their email, contacts, or messages for the maintainer, and do not send anything on their behalf.

Use short messages. Do not repeat details already established in the conversation. Never claim deployment, publication, directory acceptance, or successful playback without checking it.
