import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const surfaces = [
  "skills/podstead-migrate/SKILL.md",
  "sites/docs/src/content/docs/guides/migration.mdx",
  "sites/docs/src/content/docs/reference/migration.mdx",
];

const lockFirst = /\bLock the Podstead feed before\b[^.]*\bunlock/i;

const lockedTag = /<podcast:locked owner="[^"]+">yes<\/podcast:locked>/;

export function cutoverProblems(text) {
  const order = lockFirst.exec(text);

  if (!order) {
    return ["does not say to lock the Podstead feed before unlocking the old one"];
  }

  const [instruction] = text.slice(order.index).split(/\n\s*\n/);

  return lockedTag.test(instruction)
    ? []
    : ["does not say to confirm the owner-locked tag in the public Podstead feed"];
}

await test("a migration guide that unlocks the old feed first is rejected", () => {
  assert.deepEqual(
    cutoverProblems(
      'Unlock the old feed and set its 301, then lock the Podstead feed with `<podcast:locked owner="a@b.co">yes</podcast:locked>`.',
    ),
    ["does not say to lock the Podstead feed before unlocking the old one"],
  );
  assert.deepEqual(
    cutoverProblems("Lock the Podstead feed before you unlock the old one.\n\nThen redirect."),
    ["does not say to confirm the owner-locked tag in the public Podstead feed"],
  );
});

await test("every shipped migration guide locks the new feed before the old one is unlocked", () => {
  for (const file of surfaces) {
    assert.deepEqual(
      cutoverProblems(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")),
      [],
      file,
    );
  }
});
