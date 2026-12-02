# @podstead/installer

Cloudflare Alchemy installer and deployment bundle for [Podstead](https://podstead.wking.dev/).

Requires Node.js `^24.22.0 || ^26.12.0`.

## Usage

Validate an installation configuration without making remote changes:

```sh
podstead-install --validate --file installation.local.json
```

Preview a deployment plan and apply it:

```sh
podstead-install --plan --file installation.local.json
podstead-install --file installation.local.json
```

See the [installation guide](https://podstead.wking.dev/docs/start/install/) for prerequisites, Cloudflare Access setup, and remote state configuration.
