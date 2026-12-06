import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { Effect, FileSystem, FiberSet, Option, Schema, Stream } from "effect";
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

const readBody = Effect.fn(function* (request: IncomingMessage, maxBytes: number) {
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
        if (bytes + chunk.length > maxBytes) {
          return Effect.fail(
            new LocalError({
              operation: "preview.input",
              message: "Preview request exceeds the allowed size.",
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

  return Buffer.concat(chunks);
});

const input = Effect.fn(function* (request: IncomingMessage) {
  const bytes = yield* readBody(request, 1024 * 1024);

  return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json))(
    bytes.toString("utf8"),
  );
});

const rewriteUrlOrigin = (value: string, remoteOrigin: string, localOrigin: string) =>
  value.startsWith(`${remoteOrigin}/`)
    ? `${localOrigin}${value.slice(remoteOrigin.length)}`
    : value;

const rewriteTransferUrls = <T>(value: T, remoteOrigin: string, localOrigin: string): T => {
  const transfer = Schema.decodeUnknownOption(
    Schema.Struct({
      partUrl: Schema.String,
      completeUrl: Schema.String,
      abortUrl: Schema.String,
    }),
  )(value);

  if (Option.isNone(transfer)) {
    return value;
  }

  return {
    ...value,
    partUrl: rewriteUrlOrigin(transfer.value.partUrl, remoteOrigin, localOrigin),
    completeUrl: rewriteUrlOrigin(transfer.value.completeUrl, remoteOrigin, localOrigin),
    abortUrl: rewriteUrlOrigin(transfer.value.abortUrl, remoteOrigin, localOrigin),
  };
};

const forward = Effect.fn(function* (
  request: IncomingMessage,
  response: ServerResponse,
  client: ReturnType<typeof createClient>,
  operation: Operation,
  remoteOrigin: string,
  localOrigin: string,
) {
  const command = yield* Schema.decodeUnknownEffect(operations[operation].input, {
    onExcessProperty: "error",
  })(yield* input(request));

  const value = yield* client.call(operation, command);

  const rewritten =
    operation === "prepare_upload" || operation === "get_upload"
      ? rewriteTransferUrls(value, remoteOrigin, localOrigin)
      : value;

  respond(response, 200, { value: rewritten });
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
  const remoteOrigin = new URL(options.connection.url).origin;
  const client = createClient(options.connection);

  const privateFiles = yield* Effect.forEach(options.privateFiles, (file) =>
    fs
      .realPath(file)
      .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(resolve(file)))),
  );

  const vite = yield* Effect.tryPromise({
    try: () => import("vite"),
    catch: (cause) =>
      new LocalError({
        operation: "preview",
        message:
          "The preview needs vite from the workspace. Run npm run dev inside the workspace, or podstead workspace install first.",
        cause,
      }),
  });

  const server = yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: () =>
        vite.createServer({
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
    const task = request.url?.startsWith("/api/transfers/")
      ? transferRequest(request, response, options.connection, remoteOrigin, origin, options.port)
      : request.url?.startsWith("/api/")
        ? apiRequest(request, response, client, remoteOrigin, origin, options.port)
        : allowFile(request, directory, privateFiles).pipe(
            Effect.match({
              onSuccess: (allowed) =>
                allowed
                  ? next()
                  : respond(response, 403, {
                      error: "Private files and symlink aliases are unavailable in the preview.",
                    }),
              onFailure: () => respond(response, 400, { error: "Invalid file request." }),
            }),
          );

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

const validPreviewOrigin = (request: IncomingMessage, origin: string, port: number) =>
  request.headers.host === `127.0.0.1:${port}` &&
  request.headers.origin === origin &&
  request.headers["sec-fetch-site"] !== "cross-site";

const transferRequest = Effect.fn(function* (
  request: IncomingMessage,
  response: ServerResponse,
  connection: Connection,
  remoteOrigin: string,
  origin: string,
  port: number,
) {
  if (!validPreviewOrigin(request, origin, port)) {
    respond(response, 403, {
      error: { code: "Forbidden", message: "Use the local preview origin.", retryable: false },
    });

    return;
  }

  const method = request.method;

  if (method !== "PUT" && method !== "POST" && method !== "DELETE") {
    respond(response, 400, {
      error: { code: "Validation", message: "Unsupported transfer method.", retryable: false },
    });

    return;
  }

  const fetcher = connection.fetch ?? globalThis.fetch;
  const isHeaderRecord = Schema.is(Schema.Record(Schema.String, Schema.String));

  yield* Effect.gen(function* () {
    const body = yield* readBody(request, 11 * 1024 * 1024);

    const extra = !connection.headers
      ? {}
      : isHeaderRecord(connection.headers)
        ? connection.headers
        : yield* Effect.tryPromise({
            try: () =>
              Promise.resolve(
                connection.headers && !isHeaderRecord(connection.headers)
                  ? connection.headers()
                  : {},
              ),
            catch: () =>
              new LocalError({
                operation: "preview.transfer",
                message: "Cannot resolve preview headers.",
              }),
          });

    const headers = new Headers({ Origin: remoteOrigin, ...extra });

    if (request.headers["content-type"]) {
      headers.set("Content-Type", request.headers["content-type"]);
    }

    const controller = yield* Effect.acquireRelease(
      Effect.sync(() => new AbortController()),
      (controller) => Effect.sync(() => controller.abort()),
    );

    const upstream = yield* Effect.tryPromise({
      try: () =>
        fetcher(`${remoteOrigin}${request.url ?? ""}`, {
          method,
          headers,
          signal: controller.signal,
          redirect: "error",
          body: method === "DELETE" ? undefined : new Uint8Array(body),
        }),
      catch: () =>
        new LocalError({
          operation: "preview.transfer",
          message: "Transfer request failed.",
        }),
    });

    const payload = yield* Effect.tryPromise({
      try: () => upstream.json(),
      catch: () =>
        new LocalError({
          operation: "preview.transfer",
          message: "Invalid transfer response.",
        }),
    });

    respond(response, upstream.status, payload);
  }).pipe(
    Effect.scoped,
    Effect.catch((error) =>
      Effect.sync(() => {
        respond(response, 400, {
          error: {
            code: "Transport",
            message: error instanceof Error ? error.message : "Transfer failed.",
            retryable: true,
          },
        });
      }),
    ),
  );
});

const apiRequest = Effect.fn(function* (
  request: IncomingMessage,
  response: ServerResponse,
  client: ReturnType<typeof createClient>,
  remoteOrigin: string,
  origin: string,
  port: number,
) {
  if (!validPreviewOrigin(request, origin, port)) {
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

  yield* forward(request, response, client, operation, remoteOrigin, origin).pipe(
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
