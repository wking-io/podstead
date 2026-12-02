import { strict as assert } from "node:assert";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { initializeRevisionHistory, recordRevision } from "@podstead/worker/storage/revisions";

await test("revision history initializes idempotently and rejects overwriting immutable content", () => {
  const db = new DatabaseSync(":memory:");

  const sql = {
    exec(query, ...bindings) {
      return { toArray: () => db.prepare(query).all(...bindings) };
    },
  };

  const storage = {
    exec(query, ...bindings) {
      db.prepare(query).run(...bindings);
    },
  };

  initializeRevisionHistory(storage);
  const first = JSON.stringify({ slug: "test-show", revision: 1 });
  recordRevision(storage, "show", "test-show", 1, first);
  initializeRevisionHistory(storage);
  recordRevision(
    storage,
    "show",
    "test-show",
    2,
    JSON.stringify({ slug: "test-show", revision: 2 }),
  );
  assert.equal(
    sql.exec("SELECT document FROM podcast_revisions WHERE revision=1").toArray()[0].document,
    first,
  );
  assert.throws(() => recordRevision(storage, "show", "test-show", 1, "{}"), /UNIQUE/);
  db.close();
});
