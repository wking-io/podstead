import { resolve } from "node:path";
import { Effect, FileSystem, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createClient } from "../packages/sdk/dist/index.js";

const accessToken = Effect.gen(function* () {
  const child = yield* ChildProcess.make(
    "cloudflared",
    ["access", "token", `-app=${new URL(process.argv[2]).origin}`],
    {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
      forceKillAfter: 2000,
    },
  );

  const [output, code] = yield* Effect.all(
    [child.stdout.pipe(Stream.decodeText(), Stream.mkString), child.exitCode],
    { concurrency: "unbounded" },
  );

  if (code !== 0) {
    return yield* Effect.fail(new Error("Cannot obtain Access token."));
  }

  return output.trim();
}).pipe(
  Effect.scoped,
  Effect.mapError(
    () => new Error("Sign in with cloudflared access login for this management host first."),
  ),
);

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const url = yield* Effect.try(() => new URL(process.argv[2] ?? ""));
  const headers = {};

  if (process.env.PODSTEAD_MCP_TOKEN_FILE) {
    const saved = yield* fs.readFileString(process.env.PODSTEAD_MCP_TOKEN_FILE);

    const credential = yield* Schema.decodeUnknownEffect(
      Schema.fromJsonString(Schema.Struct({ token: Schema.String.check(Schema.isMinLength(1)) })),
    )(saved);

    headers.Authorization = `Bearer ${credential.token}`;
  } else if (!["localhost", "127.0.0.1"].includes(url.hostname)) {
    headers["cf-access-token"] = yield* accessToken;
  }

  const client = createClient({ url: url.href, headers });
  const directory = resolve("backups", new Date().toISOString().replaceAll(/[:.]/g, "-"));
  yield* fs.makeDirectory(directory, { recursive: true, mode: 0o700 });
  let after = "";

  do {
    const shows = yield* client.call("list_podcasts", { after });

    for (const { slug } of shows.items) {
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
          yield* fs.rename(temporary, `${directory}/${slug}.ndjson`);
          console.log(`Exported ${slug}`);
        }),
      );
    }

    after = shows.next ?? "";
  } while (after);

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
        process.exitCode = 1;
      },
    }),
  ),
);
