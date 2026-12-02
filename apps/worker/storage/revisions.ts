export function initializeRevisionHistory(sql: Pick<SqlStorage, "exec">) {
  sql.exec(`CREATE TABLE IF NOT EXISTS podcast_revisions (
    kind TEXT NOT NULL, resource_id TEXT NOT NULL, revision INTEGER NOT NULL, document TEXT NOT NULL,
    PRIMARY KEY (kind, resource_id, revision)
  )`);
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
