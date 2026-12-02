import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { createServer } from "vite";
import { Effect, FileSystem, FiberSet, Schema, Stream } from "effect";
import { NodeStream } from "@effect/platform-node";
import { createClient, operations, DomainError, Operation } from "../../sdk/src/index";
import type { Connection } from "../../sdk/src/index";
import { LocalError } from "./errors";

function respond<T>(response: ServerResponse, status: number, body: T) {
  if (response.destroyed || response.writableEnded) {
    return;
  }

  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(body));
}

const input = Effect.fn(function* (request: IncomingMessage) {
  const chunks: Array<Uint8Array> = [];
  yield* NodeStream.fromReadable({
    evaluate: () => request,
    closeOnDone: false,
    onError: (cause) =>
      new LocalError({
        operation: "preview.input",
        message: "Cannot read the preview request.",
        cause,
      }),
  }).pipe(
    Stream.runFoldEffect(
      () => 0,
      (bytes, chunk) => {
        if (bytes + chunk.length > 1024 * 1024) {
          return Effect.fail(
            new LocalError({
              operation: "preview.input",
              message: "Preview requests must be no larger than 1 MiB.",
            }),
          );
        }

        chunks.push(chunk);

        return Effect.succeed(bytes + chunk.length);
      },
    ),
    Effect.ensuring(
      Effect.sync(() => {
        request.resume();
      }),
    ),
  );

  return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json))(
    Buffer.concat(chunks).toString("utf8"),
  );
});

const forward = Effect.fn(function* (
  request: IncomingMessage,
  response: ServerResponse,
  client: ReturnType<typeof createClient>,
  operation: Operation,
) {
  const command = yield* Schema.decodeUnknownEffect(operations[operation].input, {
    onExcessProperty: "error",
  })(yield* input(request));

  const value = yield* client.call(operation, command);
  respond(response, 200, { value });
});

const allowFile = Effect.fn(function* (
  request: IncomingMessage,
  directory: string,
  privateFiles: ReadonlyArray<string>,
) {
  const path = yield* Effect.try({
    try: () => decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname),
    catch: (cause) =>
      new LocalError({ operation: "preview.file", message: "Invalid file request.", cause }),
  });

  const fsPath = path.slice(4);

  const requested = path.startsWith("/@fs/")
    ? resolve(
        process.platform === "win32" && /^\/[A-Za-z]:\//.test(fsPath) ? fsPath.slice(1) : fsPath,
      )
    : resolve(directory, `.${path}`);

  const fs = yield* FileSystem.FileSystem;

  const actual = yield* fs
    .realPath(requested)
    .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(requested)));

  return actual === requested && !privateFiles.includes(actual);
});

export const startPreview = Effect.fn(function* (options: {
  directory: string;
  connection: Connection;
  privateFiles: Array<string>;
  port: number;
}) {
  if (!Number.isInteger(options.port) || options.port < 1024 || options.port > 65_535) {
    return yield* Effect.fail(
      new LocalError({
        operation: "preview",
        message: "Use a preview port between 1024 and 65535.",
      }),
    );
  }

  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.realPath(resolve(options.directory));
  const origin = `http://127.0.0.1:${options.port}`;
  const client = createClient(options.connection);

  const privateFiles = yield* Effect.forEach(options.privateFiles, (file) =>
    fs
      .realPath(file)
      .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(resolve(file)))),
  );

  const server = yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: () =>
        createServer({
          configFile: false,
          envDir: false,
          envPrefix: [],
          root: directory,
          publicDir: false,
          server: {
            host: "127.0.0.1",
            port: options.port,
            strictPort: true,
            cors: false,
            allowedHosts: ["127.0.0.1"],
            fs: {
              allow: [directory],
              deny: [
                "**/.env*",
                "**/.dev.vars*",
                "**/.git/**",
                "**/.podstead/**",
                "**/*.local.json",
                ...privateFiles.map((file) => file.replaceAll("\\", "/")),
                ...options.privateFiles.map((file) => resolve(file).replaceAll("\\", "/")),
              ],
            },
          },
          plugins: [
            {
              name: "podstead-preview",
              configureServer(vite) {
                vite.middlewares.use((request, response, next) => handle(request, response, next));
              },
            },
          ],
        }),
      catch: (cause) =>
        new LocalError({
          operation: "preview",
          message: "Cannot create the preview server.",
          cause,
        }),
    }),
    (server) => Effect.promise(() => server.close()),
  );

  const runFork = yield* FiberSet.makeRuntime<FileSystem.FileSystem>();

  const handle = (request: IncomingMessage, response: ServerResponse, next: () => void) => {
    const task = !request.url?.startsWith("/api/")
      ? allowFile(request, directory, privateFiles).pipe(
          Effect.match({
            onSuccess: (allowed) =>
              allowed
                ? next()
                : respond(response, 403, {
                    error: "Private files and symlink aliases are unavailable in the preview.",
                  }),
            onFailure: () => respond(response, 400, { error: "Invalid file request." }),
          }),
        )
      : apiRequest(request, response, client, origin, options.port);

    const fiber = runFork(task);
    const abort = () => fiber.interruptUnsafe();
    response.once("close", abort);
    fiber.addObserver(() => response.removeListener("close", abort));
  };

  yield* Effect.tryPromise({
    try: () => server.listen(),
    catch: (cause) =>
      new LocalError({ operation: "preview", message: "Cannot start the preview server.", cause }),
  });

  return { server, origin };
});

const apiRequest = Effect.fn(function* (
  request: IncomingMessage,
  response: ServerResponse,
  client: ReturnType<typeof createClient>,
  origin: string,
  port: number,
) {
  if (
    request.headers.host !== `127.0.0.1:${port}` ||
    request.headers.origin !== origin ||
    request.headers["sec-fetch-site"] === "cross-site"
  ) {
    respond(response, 403, {
      error: { code: "Forbidden", message: "Use the local preview origin.", retryable: false },
    });

    return;
  }

  const operation = request.url?.slice("/api/v1/".length);

  if (
    request.method !== "POST" ||
    !request.url?.startsWith("/api/v1/") ||
    !Schema.is(Operation)(operation) ||
    request.headers["content-type"]?.split(";")[0] !== "application/json"
  ) {
    respond(response, 400, {
      error: { code: "Validation", message: "Use a canonical JSON operation.", retryable: false },
    });

    return;
  }

  yield* forward(request, response, client, operation).pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        respond(response, 400, {
          error:
            error instanceof DomainError
              ? { code: error.code, message: error.message, retryable: error.retryable }
              : { code: "Validation", message: "Invalid preview request.", retryable: false },
        });
      }),
    ),
  );
});
