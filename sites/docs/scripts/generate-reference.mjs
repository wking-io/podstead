import { mkdir, writeFile } from "node:fs/promises";
import { Schema } from "effect";
import { operations, operationNames, outputs } from "../../../packages/contracts/src/index.ts";

const schemas = Object.fromEntries(operationNames.map((name) => {
  const operation = operations[name];
  const input = Schema.toJsonSchemaDocument(operation.input);
  const output = Schema.toJsonSchemaDocument(outputs[name]);

  return [name, {
    description: operation.description,
    capability: operation.capability,
    mutates: operation.mutates,
    input: { ...input.schema, $defs: input.definitions },
    output: { ...output.schema, $defs: output.definitions },
  }];
}));

const rows = operationNames.map((name) => {
  const operation = operations[name];

  return `| \`${name}\` | \`${operation.capability}\` | ${operation.mutates ? "Yes" : "No"} |`;
});

const text = `---
title: "Operations"
description: "The operations shared by the HTTP API, MCP, SDK, and CLI."
sidebar:
  order: 2
---

This list and the [input and output schemas](/operations.json) are generated from the same contracts the server uses. Check \`capabilities\` on your installation for its version and your effective permissions.

The CLI, SDK, and MCP use these operation names. The HTTP endpoint is \`POST /api/v1/OPERATION\`. See [agent connections](/start/connect/) for authentication and [the CLI reference](/reference/cli/) for command examples.

| Operation | Required capability | Changes state |
| --- | --- | --- |
${rows.join("\n")}

## Inputs and results

Use the operation's \`input\` JSON Schema in [operations.json](/operations.json) for required fields, defaults, limits, and allowed values. Its \`output\` schema describes the result. These are operation payloads; the HTTP transport wraps responses in a result or error envelope.

Most mutations require an \`idempotencyKey\`. Use a fresh key for a new intent and keep the same key and input when retrying an uncertain request. Check each schema: \`delete_ui_feedback\`, for example, takes only its draft ID. Keys do not bypass permissions, revision checks, or changed state.

Read current revisions before saving or preparing a release. Do not guess revision numbers. Read release status after a timeout before making another publication request.

## Backups

\`export_metadata\` returns pages of \`{table, values}\` records. A backup file for \`restore_podcast\` is NDJSON: the header \`{"format":3,"slug":"SHOW"}\` on the first line, then one record per line. \`podstead backup\` and \`podstead restore\` write and read these files. See [Back up your podcast](/guides/backups/).

## Additional checks

The capability column is the first permission check, not a complete authorization policy. The server also checks show scope, ownership, referenced revisions, and the current state. Withdrawing an episode needs \`releases:withdraw\` in addition to preparing and publishing its release. Grant and feedback administration remain owner-only.

The stdio adapter also offers local file upload. It reads only inside its configured upload root. Raw audio never needs to pass through the conversation.

Preparing a UI feedback draft does not submit a GitHub issue. [Feedback rules](/agents/feedback/) still apply.
`;

await mkdir(new URL("../public", import.meta.url), { recursive: true });

await writeFile(new URL("../public/operations.json", import.meta.url), JSON.stringify(schemas, null, 2) + "\n");

await writeFile(new URL("../src/content/docs/reference/operations.mdx", import.meta.url), text);
