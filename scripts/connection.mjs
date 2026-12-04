import { Console, Effect, FileSystem, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { NodeRuntime, NodeServices } from "@effect/platform-node";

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

export const resolveConnection = Effect.fn(function* (rawUrl, usage) {
  const fs = yield* FileSystem.FileSystem;

  const url = yield* Effect.try({
    try: () => new URL(rawUrl),
    catch: () => new Error(`Invalid URL: ${rawUrl}\n${usage}`),
  });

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
              "cloudflared is required for a remote management host. Install cloudflared or set PODSTEAD_MCP_TOKEN_FILE.",
            ),
      ),
    );
  }

  return { url: url.href, headers };
});

export const runScript = (main) =>
  NodeRuntime.runMain(
    main.pipe(
      Effect.provide(NodeServices.layer),
      Effect.catch((error) =>
        Console.error(error.message).pipe(
          Effect.andThen(
            Effect.sync(() => {
              process.exitCode = error.message.includes("Usage:") ? 2 : 1;
            }),
          ),
        ),
      ),
    ),
  );
