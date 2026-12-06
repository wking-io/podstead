# Podstead UI

`@podstead/ui` is the set of building blocks for local UI: React components, shared composition primitives, and a registry of UI rules. It has no recipes or templates; agents compose whatever the user asks to see. The components use Cloudflare Kumo. Chat is the default interface. Agents build a temporary view only when the user asks to see something; developers can also use the kit for permanent pages they host themselves. Podstead itself hosts no views.

Install the UI kit with its peer dependencies:

```sh
npm i @podstead/ui react@19 react-dom@19 "effect@^4.1.6"
```

Import `@podstead/ui/style.css` once in your entry point. The package includes its styles; a consuming app does not need a Tailwind build.

```tsx
import { TaskView, type OperationClient } from "@podstead/ui";
import "@podstead/ui/style.css";

export function ShowSetup({ client }: { client: OperationClient }) {
  return <TaskView view="show-setup" slug="my-show" client={client} />;
}
```

Pass an authorized operation client from the hosting environment. Do not place credentials in the view's HTML or bundle. Opening a view does not grant permissions, save changes, or publish anything.

The `@podstead/ui/registry` export describes the components, design rules and composition guidance. Local agents compose layouts with the SDK and UI primitives, then build and preview them through their coding environment.

Review custom views for accessibility, mobile layout, dark mode, permission limits, empty/error states, and saved-with-warning behavior. Tests of the existing task views do not certify a new layout.

- [UI package guide](https://podstead.wking.dev/docs/agents/ui-package/)
- [Temporary local UI](https://podstead.wking.dev/docs/agents/local-ui/)
- [Composition rules](https://github.com/wking-io/podstead/blob/main/docs/ui-design.md)
- [Source and issues](https://github.com/wking-io/podstead)

MIT licensed. See LICENSE.

The CLI's standard workspace includes compatible authoring dependencies and exposes the source guardrails through `@podstead/ui/checks`. The checks need TypeScript and PostCSS; importing components does not. Version-matched design and verification guides are shipped in `dist/guidance/`. Read them before composing a view, and inspect its behavior and phone/desktop layouts before sharing.
