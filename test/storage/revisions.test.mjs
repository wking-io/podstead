import { strict as assert } from "node:assert";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { migrateRevisionHistory, recordRevision } from "@podstead/worker/storage/revisions";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE config (id INTEGER PRIMARY KEY, document TEXT); CREATE TABLE episodes (id TEXT PRIMARY KEY, document TEXT)",
  );

  const sql = {
    exec(query, ...bindings) {
      const rows = db.prepare(query).all(...bindings);

      return { toArray: () => rows };
    },
  };

  return { db, sql };
}

await test("migration seeds only known working revisions and reruns safely", () => {
  const { db, sql } = fixture();
  const show = JSON.stringify({ slug: "test-show", revision: 8 });
  sql.exec("INSERT INTO config VALUES (1, ?)", show);

  for (const status of ["draft", "published", "scheduled"]) {
    const doc = JSON.stringify({ id: status, guid: "urn:" + status, revision: 4, status });
    sql.exec("INSERT INTO episodes VALUES (?, ?)", status, doc);
  }

  migrateRevisionHistory(sql);
  const next = JSON.stringify({ slug: "test-show", title: "new title", revision: 9 });
  recordRevision(sql, "show", "test-show", 9, next);
  sql.exec("UPDATE config SET document = ?", next);
  migrateRevisionHistory(sql);
  assert.deepEqual(
    sql
      .exec("SELECT document FROM podcast_revisions WHERE kind='show' ORDER BY revision")
      .toArray()
      .map((r) => r.document),
    [show, next],
  );
  const legacy = sql.exec("SELECT document FROM episodes ORDER BY id").toArray();
  assert.deepEqual(
    sql
      .exec("SELECT document FROM podcast_revisions WHERE kind='episode' ORDER BY resource_id")
      .toArray(),
    legacy,
  );
  assert.throws(() => recordRevision(sql, "show", "test-show", 8, next), /UNIQUE/);
  db.close();
});

await test("a failed migration rolls back and can be retried", () => {
  const { db, sql } = fixture();
  sql.exec("INSERT INTO episodes VALUES ('broken', '{}')");
  db.exec("BEGIN");
  assert.throws(() => migrateRevisionHistory(sql), /NOT NULL/);
  db.exec("ROLLBACK");
  sql.exec("UPDATE episodes SET document = ?", JSON.stringify({ id: "broken", revision: 2 }));
  migrateRevisionHistory(sql);
  assert.equal(sql.exec("SELECT revision FROM podcast_revisions").toArray()[0].revision, 2);
  db.close();
});
