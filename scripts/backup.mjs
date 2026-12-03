import { resolve } from "node:path";
import { parseArgs as parseNodeArgs } from "node:util";
import { Effect, FileSystem, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createClient } from "../packages/sdk/dist/index.js";

const usage = "Usage: npm run backup -- <CONTROL_PLANE_URL> [--out <dir>]";

function parseArgs(argv) {
  let parsed;

  try {
    parsed = parseNodeArgs({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch {
    throw new Error(usage);
  }

  if (parsed.values.help || parsed.positionals.length !== 1) {
    throw new Error(usage);
  }

  if (parsed.values.out !== undefined && !parsed.values.out) {
    throw new Error(usage);
  }

  return { rawUrl: parsed.positionals[0], outDir: parsed.values.out ?? null };
}

const accessToken = Effect.fn(function* (origin) {
  const child = yield* ChildProcess.make("cloudflared", ["access", "token", `-app=${origin}`], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
    forceKillAfter: 2000,
  });

  const [output, code] = yield* Effect.all(
    [child.stdout.pipe(Stream.decodeText(), Stream.mkString), child.exitCode],
    { concurrency: "unbounded" },
  );

  if (code !== 0) {
    return yield* Effect.fail(
      new Error("Sign in with cloudflared access login for this management host first."),
    );
  }

  return output.trim();
}, Effect.scoped);

const optionalDirectoryList = (client, operation) =>
  client.call(operation, {}).pipe(
    Effect.catch((error) => {
      if (Schema.is(Schema.Struct({ code: Schema.Literal("Forbidden") }))(error)) {
        return Effect.succeed(null);
      }

      return Effect.fail(error);
    }),
  );

const assertNotExists = Effect.fn(function* (target) {
  const fs = yield* FileSystem.FileSystem;

  if (yield* fs.exists(target)) {
    return yield* Effect.fail(new Error(`Refusing to overwrite existing backup file: ${target}`));
  }
});

const commitExclusive = Effect.fn(function* (temporary, target) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs
    .link(temporary, target)
    .pipe(
      Effect.mapError(() => new Error(`Refusing to overwrite existing backup file: ${target}`)),
    );
});

const writeDirectoryBackup = Effect.fn(function* (directory, shows, collaborators, grants) {
  const fs = yield* FileSystem.FileSystem;
  const target = `${directory}/directory.json`;
  yield* assertNotExists(target);
  yield* Effect.scoped(
    Effect.gen(function* () {
      const staging = yield* fs.makeTempDirectoryScoped({ directory, prefix: ".partial-" });
      const temporary = `${staging}/directory.json`;

      const payload = {
        format: 1,
        exportedAt: new Date().toISOString(),
        shows,
        collaborators,
        grants,
      };

      yield* fs.writeFileString(temporary, JSON.stringify(payload, null, 2) + "\n", {
        mode: 0o600,
        flag: "wx",
      });
      yield* commitExclusive(temporary, target);
    }),
  );
});

const resolveHeaders = Effect.fn(function* (url) {
  const fs = yield* FileSystem.FileSystem;
  const headers = {};

  if (process.env.PODSTEAD_MCP_TOKEN_FILE) {
    const saved = yield* fs.readFileString(process.env.PODSTEAD_MCP_TOKEN_FILE);

    const credential = yield* Schema.decodeUnknownEffect(
      Schema.fromJsonString(Schema.Struct({ token: Schema.String.check(Schema.isMinLength(1)) })),
    )(saved);

    headers.Authorization = `Bearer ${credential.token}`;
  } else if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    headers["cf-access-token"] = yield* accessToken(url.origin).pipe(
      Effect.mapError((error) =>
        error.message.includes("cloudflared access login")
          ? error
          : new Error(
              "cloudflared is required for remote Access backups. Install cloudflared or set PODSTEAD_MCP_TOKEN_FILE.",
            ),
      ),
    );
  }

  return headers;
});

const exportShow = Effect.fn(function* (client, directory, slug) {
  const fs = yield* FileSystem.FileSystem;
  const target = `${directory}/${slug}.ndjson`;
  yield* assertNotExists(target);
  yield* Effect.scoped(
    Effect.gen(function* () {
      const staging = yield* fs.makeTempDirectoryScoped({ directory, prefix: ".partial-" });
      const temporary = `${staging}/${slug}.ndjson`;
      yield* fs.writeFileString(temporary, JSON.stringify({ format: 3, slug }) + "\n", {
        mode: 0o600,
        flag: "wx",
      });
      let cursor = 0;
      let version;

      do {
        const input = { slug, after: cursor };

        if (version) {
          input.version = version;
        }

        const page = yield* client.call("export_metadata", input);
        version = page.version;
        yield* fs.writeFileString(
          temporary,
          page.records.map((record) => JSON.stringify(record)).join("\n") + "\n",
          { flag: "a" },
        );
        cursor = page.next;
      } while (cursor !== null);

      yield* client.call("export_metadata", { slug, after: 0, version });
      yield* commitExclusive(temporary, target);
      console.log(`Exported ${slug}`);
    }),
  );
});

const main = Effect.gen(function* () {
  const { rawUrl, outDir } = yield* Effect.try({
    try: () => parseArgs(process.argv.slice(2)),
    catch: (error) => (error instanceof Error ? error : new Error(usage)),
  });

  const fs = yield* FileSystem.FileSystem;

  const url = yield* Effect.try({
    try: () => new URL(rawUrl),
    catch: () => new Error(`Invalid URL: ${rawUrl}\n${usage}`),
  });

  const headers = yield* resolveHeaders(url);
  const client = createClient({ url: url.href, headers });

  const directory = outDir
    ? resolve(outDir)
    : resolve("backups", new Date().toISOString().replaceAll(/[:.]/g, "-"));

  yield* fs.makeDirectory(directory, { recursive: true, mode: 0o700 });
  yield* assertNotExists(`${directory}/directory.json`);
  const allShows = [];
  let after = "";

  do {
    const shows = yield* client.call("list_podcasts", { after });
    allShows.push(...shows.items);

    for (const { slug } of shows.items) {
      yield* exportShow(client, directory, slug);
    }

    after = shows.next ?? "";
  } while (after);

  const collaborators = yield* optionalDirectoryList(client, "list_collaborators");
  const grants = yield* optionalDirectoryList(client, "list_grants");
  yield* writeDirectoryBackup(directory, allShows, collaborators, grants);
  console.log("Exported directory.json");

  if (collaborators === null || grants === null) {
    console.log(
      "Note: collaborator/grant metadata skipped (requires grants:manage owner permissions).",
    );
  }

  console.log(
    `Metadata saved to ${directory}. Copy both R2 buckets separately; metadata is not a media backup.`,
  );
});

NodeRuntime.runMain(
  main.pipe(
    Effect.provide(NodeServices.layer),
    Effect.match({
      onSuccess: () => {},
      onFailure: (error) => {
        console.error(error.message);
        process.exitCode = error.message.includes("Usage:") ? 2 : 1;
      },
    }),
  ),
);
