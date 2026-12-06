# Podstead UI

`@podstead/ui` is the set of building blocks for local UI: React components, shared composition primitives, and a registry of UI rules. It has no recipes or templates; agents compose whatever the user asks to see. The components use Cloudflare Kumo. Chat is the default interface. Agents build a temporary view only when the user asks to see something; developers can also use the kit for permanent pages they host themselves. Podstead itself hosts no views.

Install the UI kit with its peer dependencies:

```sh
npm i @podstead/ui react@19 react-dom@19 "effect@^4.1.6"
```

Import `@podstead/ui/style.css` once in your entry point. The package includes its styles; a consuming app does not need a Tailwind build.

The kit has components, not complete screens. Compose what the request needs:

```tsx
import { Effect } from "effect";
import { createClient } from "@podstead/sdk";
import { TaskFrame, ResourceHeader, Section, ShowNotesPreview } from "@podstead/ui";
import "@podstead/ui/style.css";

const client = createClient({ url: location.origin });

export async function showDescription(slug: string) {
  const { show } = await Effect.runPromise(client.call("get_podcast", { slug }));

  return (
    <TaskFrame>
      <ResourceHeader title={show.title} />
      <Section title="Description">
        <ShowNotesPreview value={show.description} />
      </Section>
    </TaskFrame>
  );
}
```

Call Podstead through an authorized transport, such as the local workspace preview. Do not place credentials in the view's HTML or bundle. Opening a view does not grant permissions, save changes, or publish anything.

The `@podstead/ui/registry` export describes the components, design rules and composition guidance. Local agents compose layouts with the SDK and UI primitives, then build and preview them through their coding environment.

Review custom views for accessibility, mobile layout, dark mode, permission limits, empty/error states, and saved-with-warning behavior. Tests of the kit's components do not certify a new layout.

- [UI package guide](https://podstead.wking.dev/docs/agents/ui-package/)
- [Temporary local UI](https://podstead.wking.dev/docs/agents/local-ui/)
- [Composition rules](https://github.com/wking-io/podstead/blob/main/docs/ui-design.md)
- [Source and issues](https://github.com/wking-io/podstead)

MIT licensed. See LICENSE.

The CLI's standard workspace includes compatible authoring dependencies and exposes the source guardrails through `@podstead/ui/checks`. The checks need TypeScript and PostCSS; importing components does not. Version-matched design and verification guides are shipped in `dist/guidance/`. Read them before composing a view, and inspect its behavior and phone/desktop layouts before sharing.
