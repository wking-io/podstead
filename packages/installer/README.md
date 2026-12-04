# @podstead/installer

Cloudflare Alchemy installer and deployment bundle for [Podstead](https://podstead.wking.dev/).

Requires Node.js `^24.22.0 || ^26.12.0`.

## Usage

Start with `infra/installation.example.json` from the source checkout and [choose your hostnames](https://podstead.wking.dev/docs/start/install/#choosing-your-hostnames) before editing it. Use distinct, unused hostnames such as `studio.example.com` for management and `podcasts.example.com` for public feeds. `--plan` and deploy check that both are free before creating anything, and stop before moving the hostnames of an existing install unless you pass `--confirm-media-host-change` or `--confirm-control-host-change`. Remote state lives in a Worker named `<name>-state` unless `state.workerName` says otherwise. All shows share one public media hostname, so use a domain you plan to keep.

Validate an installation configuration without making remote changes:

```sh
podstead-install --validate --file installation.local.json
```

Preview a deployment plan and apply it:

```sh
podstead-install --plan --file installation.local.json
podstead-install --file installation.local.json
```

Run a local server on this computer, with local sign-in and simulated storage in `.podstead/local`:

```sh
podstead-install dev
```

See the [installation guide](https://podstead.wking.dev/docs/start/install/) for prerequisites, Cloudflare Access setup, and remote state configuration.
