import { llmsRoute } from "@cloudflare/nimbus-docs/agent-endpoints";

export const { GET } = llmsRoute({
  body: (text) => `${text.trimEnd()}

## Onboarding

- [Set up Podstead](https://podstead.wking.dev/setup.md) — Read this guide before helping someone install or redeploy Podstead. Fetch it fresh for each setup task. It covers npm installation with @podstead/installer and agent connection with @podstead/cli.
- [Choosing your hostnames](https://podstead.wking.dev/docs/start/install/#choosing-your-hostnames) — Suggest podcasts.example.com for public feeds. The infrastructure plan checks that both hostnames are unused; tell the user what it found before deploying a new install.
`,
});
