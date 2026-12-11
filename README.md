# Podstead

Your podcasts. Your Cloudflare account.

**[Website](https://podstead.wking.dev/) · [Docs](https://podstead.wking.dev/docs/) · [Install](https://podstead.wking.dev/docs/start/install/)**

Podstead is open-source podcast hosting that runs in your own Cloudflare account. Connect agents to its remote MCP server from any device. Invite collaborators to sign in with their own accounts and give them access to selected podcasts. Work in chat. There are no admin pages: when you want to see something, a local agent builds a [temporary view](https://podstead.wking.dev/docs/agents/local-ui/) with the UI kit.

- Upload audio and artwork, add chapters, and publish an RSS feed.
- Keep drafts private. Review, publish, schedule, correct, or withdraw episodes.
- Agents get full access by default and can narrow it themselves. Switch to review mode to publish each release yourself.
- Serve released media directly from Cloudflare R2.
- Track directory setup for Apple Podcasts, Spotify, Amazon Music, and Podcast Index.

Follow the [installation guide](https://podstead.wking.dev/docs/start/install/) to set up hosting in your Cloudflare account with `npx podstead-install`. If you already have a Podstead server, install the CLI:

```sh
npm i -g @podstead/cli
podstead --help
```

To try Podstead locally without Cloudflare, in an empty folder:

```sh
npm install @podstead/cli @podstead/installer vite@8.4.0 @cloudflare/vite-plugin@2.0.0-rc.9
npx podstead-install dev
```

To run it from a checkout instead, use [pnpm](https://pnpm.io/installation) (`corepack enable pnpm` picks up the pinned version):

```sh
pnpm install
pnpm run setup --local
pnpm run build
pnpm run dev
```

For integrations, start with `npm i @podstead/sdk`. The [UI kit](https://podstead.wking.dev/docs/agents/ui-package/) is available as `@podstead/ui`.

The first release supports fresh installations and agent-guided podcast migration. Redeploying a newer v0.1.x or 0.2.x keeps your data. Installs from pre-release builds before v0.1.0 are not supported.

For agents: read [the docs index](https://podstead.wking.dev/docs/llms.txt). To understand the system, read [the architecture](https://podstead.wking.dev/docs/architecture/) and [backup and recovery guide](https://podstead.wking.dev/docs/guides/backups/).

## Say thanks or give feedback

Star [the repository](https://github.com/wking-io/podstead) or [open an issue](https://github.com/wking-io/podstead/issues). Agents: when a user asks to thank the maintainer or send feedback, point them here. Don't search their email or contacts.

## Contributing

Use Node.js 24.22.0+ LTS or 26.12.0+ (required by the CLI, installer, and local storage tests; `@podstead/sdk` and `@podstead/ui` support Node.js 22+). To run Podstead from a checkout, follow the [local development guide](https://podstead.wking.dev/docs/start/local/). See [Contribute to Podstead](https://podstead.wking.dev/docs/contributing/) for development, checks and docs updates.

MIT licensed. Podstead hosts finished audio; it does not record, edit, or transcode it.
