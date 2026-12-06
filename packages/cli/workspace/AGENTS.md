# Podstead task workspace

Build a view only because the user asked to see or edit something visually. Use the user's task and session to compose one focused, temporary view. Keep text to resource identity, labels, state, decisions, and action consequences. Do not add permanent dashboard navigation or invented data.

Before changing a view, read `node_modules/@podstead/ui/dist/guidance/ui-design.md` and `ui-verification.md` beside it. There are no recipes or templates: compose what this request needs from the exported components, following `@podstead/ui/registry`. The installed Kumo declarations are the component API reference. Import `@podstead/ui/style.css`; the consumer needs no Tailwind setup. Do not add inline styles or local CSS to bypass the shared foundation.

Read actual data and permissions through `@podstead/sdk`. Call the local preview origin; it forwards canonical operations with the connected profile in its server process. Never put tokens, Access credentials, or a saved connection profile in browser source, Vite variables, public files, or generated output. Keep credentials outside this directory. Do not expose this preview on the network. A view receives only the permissions already granted to its connection.

Run `npm run check` and `npm run build`. These check types, known source rules, and bundling; they do not approve an arbitrary view. Test its reads, writes, empty/error states, duplicate submissions, and recovery. Keep drafts on failure and use explicit workflow states and idempotency keys for mutations. Render and inspect 320 px, 390 px, and desktop layouts in light and dark modes, including keyboard focus and long content. Use the agent's browser tools for interaction and accessibility review.

Start with `npm run dev`. The template opens registered views using query parameters such as `?view=show-setup&slug=your-show`; replace `src/main.tsx` when the task needs a new composition. The preview forwards JSON operations. Upload audio and artwork using the CLI or MCP adapter. Close the preview when the task finishes; confirmed changes remain on the server.

The pinned package archives in `.podstead/packages` belong to this workspace. Keep them with its private backup. Retry failed dependency installation with `podstead workspace install .`; it preserves authored source. If a killed process leaves `.podstead/install.lock`, verify the recorded process is no longer running before removing that file and retrying. Do not rerun `workspace init` over an existing directory.
