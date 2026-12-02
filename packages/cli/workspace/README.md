# Podstead workspace

The CLI, SDK, UI kit, React, TypeScript, Vite, and design guidance are installed together. By default the workspace pins matching npm versions; `--local` installs local tarballs bundled with the CLI.

Connect using a private credential file outside this directory:

```sh
podstead connect https://studio.example.com --token-file /private/path/agent-token.json
npm run dev
```

Open the printed local address. Your agent can add task context to the URL (`?view=show-setup&slug=your-show`) or compose a new view in `src/main.tsx`. Read `AGENTS.md` before authoring. The browser calls the local preview, which forwards validated JSON operations and proxies binary transfers while keeping credentials in its server process. Server permissions still control every action.

`npm run check` validates types and known UI source rules. `npm run build` also verifies bundling. Review behavior and phone/desktop layouts with the agent's browser tools before considering a view complete. Build output is an authoring check; a static deployment needs its own authenticated transport.

After an interrupted dependency install, run `podstead workspace install .`. This retains your source. For a leftover install lock, first verify the process recorded in `.podstead/install.lock` has stopped, then remove that file and retry. Preparation failures require inspection and a fresh directory. Keep credentials and `.podstead` archives private.
