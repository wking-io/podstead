// Run inside a synchronous storage transaction. Only the current legacy document
// is known at migration time. Its status is not proof of a released revision.
export function migrateRevisionHistory(sql: Pick<SqlStorage, "exec">) {
  sql.exec("CREATE TABLE IF NOT EXISTS podcast_schema_migrations (version INTEGER PRIMARY KEY)");

  if (
    sql.exec("SELECT version FROM podcast_schema_migrations WHERE version = 1").toArray().length
  ) {
    return;
  }

  sql.exec(`CREATE TABLE podcast_revisions (
    kind TEXT NOT NULL CHECK (kind IN ('show', 'episode')),
    resource_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    document TEXT NOT NULL,
    PRIMARY KEY (kind, resource_id, revision)
  )`);
  sql.exec(`INSERT INTO podcast_revisions
    SELECT 'show', json_extract(document, '$.slug'), json_extract(document, '$.revision'), document
    FROM config`);
  sql.exec(`INSERT INTO podcast_revisions
    SELECT 'episode', id, json_extract(document, '$.revision'), document FROM episodes`);
  sql.exec("INSERT INTO podcast_schema_migrations VALUES (1)");
}

export function recordRevision(
  sql: Pick<SqlStorage, "exec">,
  kind: "show" | "episode",
  resourceId: string,
  revision: number,
  document: string,
) {
  sql.exec(
    "INSERT INTO podcast_revisions (kind, resource_id, revision, document) VALUES (?, ?, ?, ?)",
    kind,
    resourceId,
    revision,
    document,
  );
}
