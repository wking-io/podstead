import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { realpath } from "node:fs/promises";
import { createServer } from "vite";
import { Effect, Schema } from "effect";
import { createClient, operations, DomainError, Operation } from "../../sdk/src/index";
import type { Connection } from "../../sdk/src/index";

function respond<T>(response: ServerResponse, status: number, body: T) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(body));
}

async function input(request: IncomingMessage) {
  const chunks: Array<Buffer> = [];
  let bytes = 0;

  for await (const chunk of request) {
    if (!Buffer.isBuffer(chunk)) {
      throw new Error("Expected a byte stream.");
    }

    bytes += chunk.length;

    if (bytes > 1024 * 1024) {
      throw new Error("Preview requests must be no larger than 1 MiB.");
    }

    chunks.push(chunk);
  }

  return Schema.decodeUnknownSync(Schema.Json)(JSON.parse(Buffer.concat(chunks).toString("utf8")));
}

async function forward(
  request: IncomingMessage,
  response: ServerResponse,
  client: ReturnType<typeof createClient>,
  operation: Operation,
) {
  try {
    const command = Schema.decodeUnknownSync(operations[operation].input, {
      onExcessProperty: "error",
    })(await input(request));

    const result = await Effect.runPromise(client.call(operation, command));
    respond(response, 200, { value: result });
  } catch (error) {
    if (error instanceof DomainError) {
      respond(response, 400, {
        error: { code: error.code, message: error.message, retryable: error.retryable },
      });
    } else {
      respond(response, 400, {
        error: { code: "Validation", message: "Invalid preview request.", retryable: false },
      });
    }
  }
}

async function allowFile(request: IncomingMessage, directory: string, privateFiles: Array<string>) {
  const path = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname);

  const requested = path.startsWith("/@fs/")
    ? resolve(path.slice(4))
    : resolve(directory, `.${path}`);

  const actual = await realpath(requested).catch(() => requested);

  return actual === requested && !privateFiles.includes(actual);
}

export async function startPreview(options: {
  directory: string;
  connection: Connection;
  privateFiles: Array<string>;
  port: number;
}) {
  if (!Number.isInteger(options.port) || options.port < 1024 || options.port > 65_535) {
    throw new Error("Use a preview port between 1024 and 65535.");
  }

  const directory = await realpath(resolve(options.directory));
  const origin = `http://127.0.0.1:${options.port}`;
  const client = createClient(options.connection);

  const privateFiles = await Promise.all(
    options.privateFiles.map(async (file) => realpath(file).catch(() => resolve(file))),
  );

  const server = await createServer({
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
          ...privateFiles,
          ...options.privateFiles.map((file) => resolve(file)),
        ],
      },
    },
    plugins: [
      {
        name: "podstead-preview",
        configureServer(vite) {
          vite.middlewares.use((request, response, next) => {
            if (!request.url?.startsWith("/api/")) {
              void allowFile(request, directory, privateFiles)
                .then((allowed) => {
                  if (allowed) {
                    next();
                  } else {
                    respond(response, 403, {
                      error: "Private files and symlink aliases are unavailable in the preview.",
                    });
                  }
                })
                .catch(() => respond(response, 400, { error: "Invalid file request." }));

              return;
            }

            const operation = request.url.slice("/api/v1/".length);

            if (
              request.headers.host !== `127.0.0.1:${options.port}` ||
              request.headers.origin !== origin ||
              request.headers["sec-fetch-site"] === "cross-site"
            ) {
              respond(response, 403, {
                error: {
                  code: "Forbidden",
                  message: "Use the local preview origin.",
                  retryable: false,
                },
              });

              return;
            }

            if (
              request.method !== "POST" ||
              !request.url.startsWith("/api/v1/") ||
              !Schema.is(Operation)(operation) ||
              request.headers["content-type"]?.split(";")[0] !== "application/json"
            ) {
              respond(response, 400, {
                error: {
                  code: "Validation",
                  message: "Use a canonical JSON operation.",
                  retryable: false,
                },
              });

              return;
            }

            void forward(request, response, client, operation);
          });
        },
      },
    ],
  });

  await server.listen();

  return { server, origin };
}
