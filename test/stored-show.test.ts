import { Schema } from "effect";
import { env, exports } from "cloudflare:workers";
import { reset, runInDurableObject } from "cloudflare:test";
import { afterEach, expect, it } from "vitest";
import { decodeCommand } from "@podstead/contracts";
import {
  categoryToCategories,
  copyrightToCopyrightNotice,
  decodeStoredShow,
} from "@podstead/worker/storage/stored-show";
import { validate } from "@podstead/core";
import { renderFeed } from "../src/render";
import mediaAndFeed from "../sites/docs/src/content/docs/reference/media-and-feed.mdx?raw";
import legacyBackup from "./fixtures/legacy-backup.ndjson?raw";

afterEach(reset);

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

it("never renders an ownerless lock, and a show without an owner email cannot be released", () => {
  const [, , withEmail] = legacyShowRevisions;
  const ownerless = { ...withEmail, email: "", locked: true };
  const feed = renderFeed(ownerless, [], "https://podcasts.example.com", publication(1));

  expect(feed).not.toContain("podcast:locked");
  expect(feed).not.toMatch(/owner="\s*"/);
  expect(validate(ownerless).checks.map(({ id }) => id)).toContain("show.email");
  expect(validate(withEmail).checks.map(({ id }) => id)).not.toContain("show.email");

  for (const email of [" ", "host", "host @example.com"]) {
    expect(() =>
      decodeCommand("save_podcast", {
        slug: "show",
        revision: 1,
        idempotencyKey: "email",
        show: { email },
      }),
    ).toThrow();
  }
});

it("renders the lock tag exactly as the feed reference documents it", () => {
  const [, , withEmail] = legacyShowRevisions;

  const documented = /`(<podcast:locked owner="EMAIL">yes<\/podcast:locked>)`/.exec(
    mediaAndFeed,
  )?.[1];

  const render = (locked: boolean) =>
    renderFeed({ ...withEmail, locked }, [], "https://podcasts.example.com", publication(1));

  expect(documented).toBeDefined();
  expect(render(true)).toContain(documented?.replace("EMAIL", withEmail.email));
  expect(render(false)).toContain(
    documented?.replace("EMAIL", withEmail.email).replace(">yes<", ">no<"),
  );
  expect(mediaAndFeed).toMatch(/no owner email gets no tag/);
});

const StoredReply = Schema.fromJsonString(Schema.JsonObject);

function legacyShow({
  categories: _categories,
  copyrightNotice: _notice,
  ...show
}: Schema.JsonObject) {
  return { ...show, category: "Comedy", copyright: "© 2024 Ada Host" };
}

async function call(operation: string, input: Schema.JsonObject) {
  const response = await exports.default.fetch(`http://localhost:8787/api/v1/${operation}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost:8787" },
    body: JSON.stringify(input),
  });

  return Schema.decodeUnknownSync(Schema.Struct({ value: Schema.JsonObject }))(
    await response.json(),
  ).value;
}

it("upgrades saved show replies written in an old shape when a command is retried", async () => {
  const create = { slug: "legacy-reply", title: "Legacy Reply", idempotencyKey: "create" };

  const save = {
    slug: "legacy-reply",
    revision: 1,
    idempotencyKey: "save",
    show: { author: "Ada" },
  };

  await call("create_podcast", create);
  await call("save_podcast", save);

  await runInDurableObject(env.PODCASTS.getByName("legacy-reply"), (_instance, state) => {
    for (const row of state.storage.sql.exec<{ key: string; document: string }>(
      "SELECT key, document FROM command_receipts",
    )) {
      state.storage.sql.exec(
        "UPDATE command_receipts SET document=? WHERE key=?",
        JSON.stringify(legacyShow(Schema.decodeUnknownSync(StoredReply)(row.document))),
        row.key,
      );
    }
  });
  await runInDurableObject(env.DIRECTORY.getByName("directory"), (_instance, state) => {
    for (const row of state.storage.sql.exec<{ key: string; document: string }>(
      "SELECT key, document FROM installation_receipts",
    )) {
      const { result } = Schema.decodeUnknownSync(
        Schema.fromJsonString(Schema.Struct({ result: Schema.String })),
      )(row.document);

      const reply = Schema.decodeUnknownSync(StoredReply)(result);
      const show = Schema.decodeUnknownSync(Schema.JsonObject)(reply.show);
      state.storage.sql.exec(
        "UPDATE installation_receipts SET document=? WHERE key=?",
        JSON.stringify({ result: JSON.stringify({ ...reply, show: legacyShow(show) }) }),
        row.key,
      );
    }
  });

  const upgraded = {
    categories: [{ category: "Comedy" }],
    copyrightNotice: { mode: "automatic", holder: "Ada Host" },
  };

  expect(await call("save_podcast", save)).toMatchObject({ ...upgraded, author: "Ada" });
  expect((await call("create_podcast", create)).show).toMatchObject(upgraded);
});
