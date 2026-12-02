# Podstead

Your podcasts. Your Cloudflare account.

**[Website](https://podstead.wking.dev/) · [Docs](https://podstead.wking.dev/docs/) · [Install](https://podstead.wking.dev/docs/start/install/)**

Podstead is open-source podcast hosting you run with your agent, CLI, or SDK. Open a focused Kumo view when you want to review or edit something. There is no permanent dashboard to manage.

- Upload audio and artwork, add chapters, and publish an RSS feed.
- Keep drafts private. Review, publish, schedule, correct, or withdraw episodes.
- Give agents access to specific shows and tasks. Publishing is off by default.
- Serve released media directly from Cloudflare R2.
- Track directory setup for Apple Podcasts, Spotify, Amazon Music, and Podcast Index.

Start with [installation](https://podstead.wking.dev/docs/start/install/) or [try it locally](https://podstead.wking.dev/docs/start/local/). Packages currently build from source and retain the `@r2cast/*` names and `r2cast` CLI.

For agents: read [the docs index](https://podstead.wking.dev/docs/llms.txt). For people building on Podstead: read [how task views work](https://podstead.wking.dev/docs/agents/task-views/) and [the architecture](https://podstead.wking.dev/docs/architecture/).

## Contributing

Use Node.js 24.11.1 or newer. See [CONTRIBUTING.md](CONTRIBUTING.md) for development and checks, [the benchmark guide](docs/performance.md) for performance work, and [the website guide](sites/README.md) for docs and landing-page updates.

MIT licensed. Podstead hosts finished audio; it does not record, edit, or transcode it.
