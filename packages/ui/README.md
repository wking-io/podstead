# Podstead UI

`@r2cast/ui` supplies focused React task views, shared composition primitives, and a registry of UI rules and recipes. The components use Cloudflare Kumo. Chat remains the default interface; use a visual for the current task when it helps.

Peer dependencies are React 19, React DOM 19, and `effect@4.1.6`. Import `@r2cast/ui/style.css` once in your entry point. The package includes its styles; a consuming app does not need a Tailwind build. Package names and publication remain part of release preparation; see the repository's launch checklist for availability.

```tsx
import { TaskView, type OperationClient } from "@r2cast/ui";
import "@r2cast/ui/style.css";

export function ShowSetup({ client }: { client: OperationClient }) {
  return <TaskView view="show-setup" slug="my-show" client={client} />;
}
```

Pass an authorized operation client from the hosting environment. Do not place credentials in the view's HTML or bundle. Opening a view does not grant permissions, save changes, or publish anything.

The `@r2cast/ui/registry` export describes the supported views and composition guidance. Local agents can compose additional layouts with the SDK and UI primitives, then build and preview them through their coding environment. The server's `open_view` operation accepts only registered view IDs; it does not host arbitrary generated source.

Review custom views for accessibility, mobile layout, dark mode, permission limits, empty/error states, and saved-with-warning behavior. Existing recipe tests do not certify a new layout.

- [UI package guide](https://podstead.wking.dev/docs/agents/ui-package/)
- [Task views](https://podstead.wking.dev/docs/agents/task-views/)
- [Composition rules](https://github.com/wking-io/podstead/blob/main/docs/ui-design.md)
- [Source and issues](https://github.com/wking-io/podstead)

MIT licensed. See LICENSE.
