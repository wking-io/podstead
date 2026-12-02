# Podstead

Your podcasts. Your Cloudflare account.

**[Website](https://podstead.wking.dev/) · [Docs](https://podstead.wking.dev/docs/) · [Install](https://podstead.wking.dev/docs/start/install/)**

Podstead is open-source podcast hosting deployed to your own Cloudflare account. Connect agents to its remote MCP server from any device, and invite collaborators to sign in individually with access to selected podcasts. Work in chat, and open a focused Kumo view when visuals help with the task. The [task view guide](https://podstead.wking.dev/docs/agents/task-views/) explains the shipped views and local agent composition.

- Upload audio and artwork, add chapters, and publish an RSS feed.
- Keep drafts private. Review, publish, schedule, correct, or withdraw episodes.
- Give agents access to specific shows and tasks. Publishing is off by default.
- Serve released media directly from Cloudflare R2.
- Track directory setup for Apple Podcasts, Spotify, Amazon Music, and Podcast Index.

Start with [installation](docs/install.md) ([online](https://podstead.wking.dev/docs/start/install/)) or run locally:

```sh
npm ci
npm run types
npm run build
npm run dev
```

The public packages are `@podstead/cli`, `@podstead/installer`, `@podstead/sdk`, and `@podstead/ui`; the commands are `podstead` and `podstead-install`. They currently build from source and are not published yet. The first release targets fresh installations and agent-guided podcast migration; pre-release installations have no supported legacy upgrade path.

For agents: read [the docs index](https://podstead.wking.dev/docs/llms.txt). To understand the system: read [the architecture](docs/architecture.md) and [operations guide](docs/operations.md).

## Contributing

Use Node.js 24.22.0+ LTS or 26.12.0+ (required by the CLI, installer, and local storage tests; `@podstead/sdk` and `@podstead/ui` support Node.js 22+). See [CONTRIBUTING.md](CONTRIBUTING.md) for development and checks, [the benchmark guide](docs/performance.md) for performance work, and [the website guide](sites/README.md) for docs and landing-page updates.

MIT licensed. Podstead hosts finished audio; it does not record, edit, or transcode it.
