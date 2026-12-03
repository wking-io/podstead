import { llmsRoute } from "@cloudflare/nimbus-docs/agent-endpoints";

export const { GET } = llmsRoute({
  body: (text) => `${text.trimEnd()}

## Onboarding

- [Set up Podstead](https://podstead.wking.dev/setup.md) — Read this guide before helping someone install or upgrade Podstead. Fetch it fresh for each setup task.
- [Choosing your hostnames](https://podstead.wking.dev/docs/start/install/#choosing-your-hostnames) — Ask the user to confirm both hostnames before a new install.
`,
});
