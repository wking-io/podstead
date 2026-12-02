import { mkdir, writeFile, rename, rm, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Effect } from "effect";
import { createClient } from "../packages/sdk/dist/index.js";

try {
  const url = new URL(process.argv[2] ?? "");
  const headers = {};

  if (process.env.PODSTEAD_MCP_TOKEN_FILE) {
    headers.Authorization = `Bearer ${JSON.parse(await readFile(process.env.PODSTEAD_MCP_TOKEN_FILE, "utf8")).token}`;
  } else if (!["localhost", "127.0.0.1"].includes(url.hostname)) {
    const { stdout } = await promisify(execFile)("cloudflared", [
      "access",
      "token",
      `-app=${url.origin}`,
    ]).catch(() => {
      throw new Error("Sign in with cloudflared access login for this management host first.");
    });

    headers["cf-access-token"] = stdout.trim();
  }

  const client = createClient({ url: url.href, headers });
  const call = (op, input) => Effect.runPromise(client.call(op, input));
  const directory = resolve("backups", new Date().toISOString().replaceAll(/[:.]/g, "-"));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  let after = "";

  do {
    const shows = await call("list_podcasts", { after });

    for (const { slug } of shows.items) {
      const path = `${directory}/${slug}.ndjson`;
      const temporary = `${path}.partial`;
      let cursor = 0;
      let version;
      await writeFile(temporary, JSON.stringify({ format: 3, slug }) + "\n", { mode: 0o600 });

      try {
        do {
          const input = { slug, after: cursor };

          if (version) {
            input.version = version;
          }

          const page = await call("export_metadata", input);

          version = page.version;
          await writeFile(
            temporary,
            page.records.map((record) => JSON.stringify(record)).join("\n") + "\n",
            { flag: "a" },
          );
          cursor = page.next;
        } while (cursor !== null);

        await call("export_metadata", { slug, after: 0, version });
        await rename(temporary, path);
        console.log(`Exported ${slug}`);
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
    }

    after = shows.next ?? "";
  } while (after);

  console.log(
    `Metadata saved to ${directory}. Copy both R2 buckets separately; metadata is not a media backup.`,
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
