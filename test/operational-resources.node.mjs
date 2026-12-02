import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { Schema } from "effect";

for (const failExport of [false, true]) {
  await test(
    `metadata backup ${failExport ? "removes partial output after a version conflict" : "publishes a complete version-checked export"}`,
    { timeout: 15_000 },
    async () => {
      const directory = await mkdtemp(join(tmpdir(), "podstead-backup-"));
      let exports = 0;

      const server = createServer((request, response) => {
        request.resume();
        response.setHeader("Content-Type", "application/json");

        if (request.url.endsWith("list_podcasts")) {
          response.end(
            JSON.stringify({
              value: {
                items: [{ slug: "backup-show", createdAt: "2026-12-02T00:00:00Z" }],
                next: null,
              },
            }),
          );

          return;
        }

        if (request.url.endsWith("list_collaborators") || request.url.endsWith("list_grants")) {
          response.end(JSON.stringify({ value: [] }));

          return;
        }

        exports++;

        if (failExport && exports > 1) {
          response.writeHead(409);
          response.end(
            JSON.stringify({
              error: {
                code: "Conflict",
                message: "Metadata changed during export.",
                retryable: false,
              },
            }),
          );

          return;
        }

        response.end(
          JSON.stringify({
            value: {
              version: "version-1",
              next: null,
              records: [{ table: "config", values: { document: "saved" } }],
            },
          }),
        );
      });

      await new Promise((resolve) => {
        server.listen(0, "127.0.0.1", resolve);
      });

      try {
        const address = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
          server.address(),
        );

        const invocation = promisify(execFile)(
          process.execPath,
          [
            fileURLToPath(new URL("../scripts/backup.mjs", import.meta.url)),
            `http://127.0.0.1:${address.port}`,
          ],
          {
            cwd: directory,
            env: { ...process.env, PODSTEAD_MCP_TOKEN_FILE: "" },
          },
        );

        if (failExport) {
          await assert.rejects(invocation, /Metadata changed during export/);
        } else {
          await invocation;
        }

        assert.equal(exports, 2);
        const [name] = await readdir(join(directory, "backups"));
        const backup = join(directory, "backups", name);
        assert.deepEqual(
          (await readdir(backup)).sort(),
          failExport ? [] : ["backup-show.ndjson", "directory.json"],
        );

        if (!failExport) {
          const lines = (await readFile(join(backup, "backup-show.ndjson"), "utf8"))
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line));

          assert.deepEqual(lines, [
            { format: 3, slug: "backup-show" },
            { table: "config", values: { document: "saved" } },
          ]);
        }
      } finally {
        server.closeAllConnections();
        await new Promise((resolve) => {
          server.close(resolve);
        });
        await rm(directory, { recursive: true, force: true });
      }
    },
  );
}
