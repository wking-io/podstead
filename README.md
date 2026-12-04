# Podstead

Your podcasts. Your Cloudflare account.

**[Website](https://podstead.wking.dev/) · [Docs](https://podstead.wking.dev/docs/) · [Install](https://podstead.wking.dev/docs/start/install/)**

Podstead is open-source podcast hosting that runs in your own Cloudflare account. Connect agents to its remote MCP server from any device. Invite collaborators to sign in with their own accounts and give them access to selected podcasts. Work in chat, and open a focused view when a visual helps. The [task view guide](https://podstead.wking.dev/docs/agents/task-views/) explains the built-in views and how local agents can build their own.

- Upload audio and artwork, add chapters, and publish an RSS feed.
- Keep drafts private. Review, publish, schedule, correct, or withdraw episodes.
- Give agents access to specific shows and tasks. Publishing is off by default.
- Serve released media directly from Cloudflare R2.
- Track directory setup for Apple Podcasts, Spotify, Amazon Music, and Podcast Index.

Start with [installation](docs/install.md) ([online](https://podstead.wking.dev/docs/start/install/)) or run locally:

```sh
npm ci
npm run setup -- --local
npm run build
npm run dev
```

The public packages are `@podstead/cli`, `@podstead/installer`, `@podstead/sdk`, and `@podstead/ui`. The commands are `podstead` and `podstead-install`. The packages are not on npm yet, so build them from source. Podstead supports fresh installations and agent-guided podcast migration. Redeploying a newer v0.1.x keeps your data. Installs from pre-release builds before v0.1.0 are not supported.

For agents: read [the docs index](https://podstead.wking.dev/docs/llms.txt). To understand the system, read [the architecture](docs/architecture.md) and [operations guide](docs/operations.md).

## Contributing

Use Node.js 24.22.0+ LTS or 26.12.0+ (required by the CLI, installer, and local storage tests; `@podstead/sdk` and `@podstead/ui` support Node.js 22+). See [CONTRIBUTING.md](CONTRIBUTING.md) for development and checks, [the benchmark guide](docs/performance.md) for performance work, and [the website guide](sites/README.md) for docs and landing-page updates.

MIT licensed. Podstead hosts finished audio; it does not record, edit, or transcode it.
