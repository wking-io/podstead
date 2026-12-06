# @podstead/installer

Cloudflare Alchemy installer and deployment bundle for [Podstead](https://podstead.wking.dev/).

Requires Node.js `^24.22.0 || ^26.12.0`.

## Usage

In a dedicated directory for your installation, run:

```sh
npm init -y
npm i @podstead/installer
npx podstead-install init
```

This creates `installation.local.json` without overwriting an existing file. [Choose your hostnames](https://podstead.wking.dev/docs/start/install/#choosing-your-hostnames), then edit the file for your account. Use distinct, unused hostnames such as `studio.example.com` for management and `podcasts.example.com` for public feeds. `--plan` and deploy check that both are free before creating anything, and stop before moving the hostnames of an existing install unless you pass `--confirm-media-host-change` or `--confirm-control-host-change`. Remote state lives in a Worker named `<name>-state` unless `state.workerName` says otherwise. All shows share one public media hostname, so use a domain you plan to keep.

Validate an installation configuration without making remote changes:

```sh
npx podstead-install --validate --file installation.local.json
```

Preview a deployment plan and apply it:

```sh
npx podstead-install --plan --file installation.local.json
npx podstead-install --file installation.local.json
```

Run a local server on this computer, with local sign-in and simulated storage in `.podstead/local`. The local server needs Vite and the Cloudflare Vite plugin, which deploy-only installs skip:

```sh
npm i -D vite@8.4.0 @cloudflare/vite-plugin@2.0.0-rc.9
npx podstead-install dev
```

See the [installation guide](https://podstead.wking.dev/docs/start/install/) for prerequisites, Cloudflare Access setup, and remote state configuration.
