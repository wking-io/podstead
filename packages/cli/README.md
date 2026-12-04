# Podstead CLI

`@podstead/cli` provides the `podstead` command, local MCP adapter, podcast migration tools, and local workspace preview for Podstead. Cloudflare installation lives in `@podstead/installer` (`podstead-install`). It talks to your own Podstead installation; hosting and publishing use that installation's permissions.

Requires Node.js 24.22+ (24.x) or 26.12+ (26.x). Run `podstead --help` or `podstead <command> --help` for usage details. Package publication is pending; see the repository's launch checklist for availability.

```sh
podstead connect https://studio.example.com --token-file /private/agent.json
podstead podcast list
```

`podstead backup` saves podcast metadata to a private folder and `podstead restore DIR --dry-run` checks it before `podstead restore DIR` restores it. Media is not included; copy the R2 buckets separately. See [Back up your podcast](https://podstead.wking.dev/docs/guides/backups/).

For terminal-capable agents, `podstead mcp --stdio` exposes the local MCP adapter. Set `PODSTEAD_UPLOAD_ROOT` to the private folder containing files the agent may upload. Keep credentials in private files or the supported authentication flow, never in generated views or committed source.

Installation requires your own Cloudflare account, R2, a configured DNS zone, an existing Zero Trust organization, and provisioning authorization. Prepare and review the infrastructure plan before applying it. A successful configuration validation does not mean resources have been deployed.

The package carries the `podstead-migrate` skill under `dist/skills/podstead-migrate` and the inline MCP Apps task view. Imported episodes remain private; publication and old-host cutover require separate authorization. An authoring workspace also requires the SDK, UI kit, React, and build/preview tools.

- [Installation](https://podstead.wking.dev/docs/start/install/)
- [Agent connection](https://podstead.wking.dev/docs/start/connect/)
- [CLI reference](https://podstead.wking.dev/docs/reference/cli/)
- [Migration reference](https://github.com/wking-io/podstead/blob/main/docs/migration.md)
- [Source and issues](https://github.com/wking-io/podstead)

MIT licensed. See LICENSE.

## Local agent workspace

Run `podstead workspace init DIRECTORY` to create a new workspace pinned to matching npm versions of the CLI, SDK, and UI kit alongside React/Effect, TypeScript, Vite, and design guidance. Pass `--local` for pre-publish or offline setups that pack local tarballs instead of installing from npm. Setup installs dependencies and runs checks. Use `--skip-install` to prepare it first, then `podstead workspace install DIRECTORY` to finish or retry without replacing authored source.

Inside the workspace, connect to your installation and run `npm run dev`. The loopback preview forwards validated JSON operations and proxies binary transfers while keeping credentials in its server process. Keep credential files outside the workspace. `npm run check` and `npm run build` check types, source rules, and bundling. Newly authored views still need behavior and visual review.
