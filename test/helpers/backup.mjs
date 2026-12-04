import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const records = [
  { table: "config", values: { id: 1, document: "{}" } },
  { table: "public_assets", values: { key: "media/backup-show/cover.png" } },
];

const counts = {
  config: 1,
  episodes: 0,
  podcast_revisions: 0,
  released_manifest: 0,
  releases: 0,
  command_receipts: 0,
  audit_records: 0,
  public_assets: 1,
  distribution: 0,
};

const answer = (operation, body) => {
  switch (operation) {
    case "list_podcasts":
      return {
        items: [
          { slug: "backup-show", createdAt: "2026-01-01T00:00:00Z" },
          { slug: "other-show", createdAt: "2026-01-01T00:00:00Z" },
        ],
        next: null,
      };
    case "export_metadata":
      return { version: "v1", next: null, records };
    case "list_collaborators":
    case "list_grants":
      return [];
    case "restore_podcast":
      return {
        slug: body.slug,
        dryRun: true,
        counts,
        verifiedAssets: ["media/backup-show/cover.png"],
        wouldRegenerateFeed: true,
        wouldRegeneratePage: false,
      };
    default:
      throw new Error(`Unexpected operation ${operation}`);
  }
};

export async function verifyBackup(cli, directory) {
  const restores = [];

  const server = createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => reply(request, response, chunks));
  });

  const reply = (request, response, chunks) => {
    const operation = request.url.split("/").pop();
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");

    if (operation === "restore_podcast") {
      restores.push(body);
    }

    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ value: answer(operation, body) }));
  };

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const run = async (...args) => {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [cli, ...args, "--url", `http://127.0.0.1:${server.address().port}`],
        { cwd: directory, env: { ...process.env, PODSTEAD_PROFILE: join(directory, "none.json") } },
      );

      return JSON.parse(stdout);
    };

    const out = join(directory, "backup");
    const backup = await run("backup", "--out", out, "--show", "backup-show");
    assert.deepEqual(
      backup.shows.map((show) => [show.slug, show.records]),
      [["backup-show", 2]],
    );

    const lines = (await readFile(join(out, "backup-show.ndjson"), "utf8")).trim().split("\n");
    assert.deepEqual(
      lines.map((line) => JSON.parse(line)),
      [{ format: 3, slug: "backup-show" }, ...records],
    );

    const restore = await run("restore", out, "--dry-run");
    assert.equal(restores.length, 1);
    assert.equal(restores[0].dryRun, true);
    assert.equal(restores[0].createdAt, "2026-01-01T00:00:00Z");
    assert.equal(restores[0].ndjson, lines.join("\n") + "\n");
    assert.equal(restore.shows[0].wouldRegenerateFeed, true);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => {
      server.close(resolve);
    });
  }
}
