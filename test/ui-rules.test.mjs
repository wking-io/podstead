import { Effect } from "effect";
import { NodeServices } from "@effect/platform-node";
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkTsx, checkCss, checkUi } from "../scripts/check-ui.mjs";

await test("design checks reject bypasses and accept supported composition", () => {
  const invalid = `import { Surface } from '@cloudflare/kumo';
    const view = <div style={{ color: 'red' }} className="text-4xl"><h1>Title</h1><Text variant="heading">Unleveled</Text><Button>Save</Button><a href="https://example.com">Link</a></div>`;

  assert.equal(checkTsx(invalid, "view.tsx").length, 7);
  assert.deepEqual(
    checkTsx(
      `import { Text } from '@cloudflare/kumo/components/text'; const view = <Section title="Details"><Text variant="secondary">Help</Text><Button variant="primary">Save</Button></Section>`,
      "view.tsx",
    ),
    [],
  );
  assert.equal(
    checkCss(
      `.bad { color: #fff; background: var(--color-kumo-typo); font-size: 27px; letter-spacing: -1px; }`,
      "bad.css",
      "",
    ).length,
    5,
  );
  assert.deepEqual(
    checkCss(
      `.good { color: var(--text-color-kumo-default); gap: var(--podstead-gap-field); } .root { --podstead-gap-field: 16px; }`,
      "good.css",
      ":root { --text-color-kumo-default: black; }",
    ),
    [],
  );
});

await test("the shipped task UI satisfies the design rules", async () =>
  assert.deepEqual(
    await Effect.runPromise(checkUi().pipe(Effect.provide(NodeServices.layer))),
    [],
  ));
