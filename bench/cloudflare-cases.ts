import type { Fixture } from "./cloudflare-fixtures";

type StorageCase = {
  fixture: typeof Fixture.Type;
  action: string;
  expected: number;
  rowsRead: number;
  rowsWritten: number;
  pendingQueries: number;
  revisionQueries: number;
};

export function storageCases(count: number): Array<StorageCase> {
  const reads = { rowsWritten: 0, pendingQueries: 0, revisionQueries: 0 };

  return [
    {
      ...reads,
      fixture: "history",
      action: "pending",
      expected: 0,
      rowsRead: 2,
      pendingQueries: 1,
    },
    {
      ...reads,
      fixture: "history",
      action: "history",
      expected: Math.min(count, 50),
      rowsRead: 51,
    },
    {
      ...reads,
      fixture: "history",
      action: "history-late",
      expected: Math.min(count / 10, 50),
      rowsRead: 51,
    },
    {
      ...reads,
      fixture: "history",
      action: "episode",
      expected: 1,
      rowsRead: 10,
      pendingQueries: 1,
    },
    {
      ...reads,
      fixture: "episode-history",
      action: "episode",
      expected: 1,
      rowsRead: 10,
      pendingQueries: 1,
    },
    {
      fixture: "archive",
      action: "publication",
      expected: 10,
      rowsRead: 24,
      rowsWritten: 5,
      pendingQueries: 3,
      revisionQueries: 11,
    },
    {
      ...reads,
      fixture: "archive",
      action: "retry-show",
      expected: count,
      rowsRead: 4,
      rowsWritten: 2,
    },
    {
      ...reads,
      fixture: "archive",
      action: "retry-episode",
      expected: count,
      rowsRead: 4,
      rowsWritten: 2,
    },
    {
      ...reads,
      fixture: "active",
      action: "pending",
      expected: count,
      rowsRead: count,
      pendingQueries: 1,
    },
    {
      ...reads,
      fixture: "active",
      action: "snapshot",
      expected: Math.min(count, 50),
      rowsRead: 2 * count + 200,
      pendingQueries: 1,
    },
    ...(["history", "episode-history"] as const).flatMap((fixture) => [
      {
        ...reads,
        fixture,
        action: "index-build",
        expected: 1,
        rowsRead: 4 * count + 20,
        rowsWritten: fixture === "history" ? 2 : count + 2,
      },
      {
        ...reads,
        fixture,
        action: "index-upgrade",
        expected: 1,
        rowsRead: 4 * count + 20,
        rowsWritten: fixture === "history" ? 1 : count + 1,
      },
      { ...reads, fixture, action: "index-reopen", expected: 1, rowsRead: 2 },
    ]),
  ];
}
