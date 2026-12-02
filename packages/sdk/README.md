# Podstead SDK

`@r2cast/sdk` provides a typed Effect client for Podstead's operation contracts. It validates operation inputs and responses and preserves typed permission, validation, conflict, and transport failures.

The package requires `effect@4.1.6` as a peer dependency. Package names and publication remain part of release preparation; see the repository's launch checklist for availability.

```ts
import { Effect } from "effect";
import { createClient } from "@r2cast/sdk";

const client = createClient({ url: "https://studio.example.com" });
const shows = await Effect.runPromise(client.call("list_podcasts", {}));
```

Supply an authorized transport when authentication is required. Server permissions apply to every operation; constructing a client does not grant access. Never embed owner credentials in browser bundles. Use the MCP host's authorized bridge or the documented same-origin owner transport for task views.

Use separate save, prepare, and release operations to keep working drafts private. A returned release job may still be running; inspect its status before reporting publication as complete.

- [SDK guide](https://podstead.wking.dev/docs/agents/sdk/)
- [Operation reference](https://podstead.wking.dev/docs/operations.json)
- [Source and issues](https://github.com/wking-io/podstead)

MIT licensed. See LICENSE.
