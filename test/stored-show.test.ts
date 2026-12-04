import { Schema } from "effect";
import { expect, it } from "vitest";
import { decodeCommand } from "@podstead/contracts";
import {
  categoryToCategories,
  copyrightToCopyrightNotice,
  decodeStoredShow,
} from "@podstead/worker/storage/stored-show";
import { renderFeed } from "../src/render";
import legacyBackup from "./fixtures/legacy-backup.ndjson?raw";

const BackupLine = Schema.Struct({
  table: Schema.optionalKey(Schema.String),
  values: Schema.optionalKey(
    Schema.Struct({ kind: Schema.optionalKey(Schema.String), document: Schema.String }),
  ),
});

const legacyShowRevisions = legacyBackup
  .trim()
  .split("\n")
  .map((line) => Schema.decodeUnknownSync(Schema.fromJsonString(BackupLine))(line))
  .filter((line) => line.table === "podcast_revisions" && line.values?.kind === "show")
  .map((line) =>
    decodeStoredShow(
      Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(line.values?.document ?? ""),
    ),
  );

const notice = (copyright: string) => copyrightToCopyrightNotice({ copyright });

const publication = (show: number) => ({
  manifest: { generation: 1, show, episodes: {}, firstPublishedAt: "2026-12-04T10:00:00.000Z" },
  at: "2026-12-04T10:00:00.000Z",
});

it("upgrades a stored single category to the category list", () => {
  expect(categoryToCategories({ title: "Show", category: "Comedy" })).toEqual({
    title: "Show",
    categories: [{ category: "Comedy" }],
  });
  expect(categoryToCategories({ categories: [{ category: "News" }] })).toEqual({
    categories: [{ category: "News" }],
  });
});

it("upgrades stored copyright text to a copyright notice", () => {
  expect(notice("© 2024 Will King")).toEqual({
    copyrightNotice: { mode: "automatic", holder: "Will King" },
  });
  expect(notice("Copyright 2019-2024 Wren Media")).toEqual({
    copyrightNotice: { mode: "automatic", holder: "Wren Media" },
  });
  expect(notice("CC BY 4.0 Wren Media")).toEqual({
    copyrightNotice: { mode: "custom", text: "CC BY 4.0 Wren Media" },
  });
  expect(notice("")).toEqual({ copyrightNotice: { mode: "automatic", holder: "" } });
  expect(() =>
    decodeCommand("save_podcast", {
      slug: "show",
      revision: 1,
      idempotencyKey: "legacy-input",
      show: { copyright: "© 2024 Will King" },
    }),
  ).toThrow();
});

it("renders the categories and copyright of old show revisions", () => {
  const [, single, withCopyright] = legacyShowRevisions;

  expect(renderFeed(single, [], "https://podcasts.example.com", publication(2))).toContain(
    '<itunes:category text="Comedy"/>',
  );

  const feed = renderFeed(withCopyright, [], "https://podcasts.example.com", publication(3));

  expect(feed).toContain(
    '<itunes:category text="Comedy"><itunes:category text="Improv"/></itunes:category>',
  );
  expect(feed).toContain("<copyright>© 2026 Ada Host</copyright>");
});

it("locks old shows to their owner email and renders the lock setting", () => {
  const [noEmail, , withEmail] = legacyShowRevisions;

  const render = (show: typeof withEmail) =>
    renderFeed(show, [], "https://podcasts.example.com", publication(show.revision));

  expect(withEmail.locked).toBe(true);
  expect(render(withEmail)).toMatch(
    /<\/podcast:guid><podcast:locked owner="host@example\.com">yes<\/podcast:locked>\n<itunes:author>/,
  );
  expect(render({ ...withEmail, locked: false })).toContain(
    '<podcast:locked owner="host@example.com">no</podcast:locked>',
  );
  expect(noEmail.locked).toBe(true);
  expect(render(noEmail)).not.toContain("podcast:locked");
});
