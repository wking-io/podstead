import { cloudflare } from "@cloudflare/vite-plugin";
import { Effect, FileSystem } from "effect";
import { join, resolve } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { createServer } from "vite";
import { LocalError } from "./errors";
import { localFeedPath, localWorker, localWorkerExports, localWorkerName } from "./local-worker";

export type DevOptions = {
  readonly dir: string;
  readonly port: number;
};

export type DevServer = {
  readonly url: string;
  readonly mcp: string;
  readonly feeds: string;
  readonly dir: string;
};

const deployment = (file: string) =>
  fileURLToPath(new URL(`./deployment/${file}`, import.meta.url));

const devError = (operation: string, message: string) => (cause: unknown) =>
  new LocalError({ operation: `dev.${operation}`, message, cause });

export const localConfigSource = (port: number) =>
  `export default ${JSON.stringify(
    {
      worker: {
        name: localWorkerName,
        entrypoint: deployment("worker.js"),
        exports: localWorkerExports,
        ...localWorker(localWorkerName, port),
      },
    },
    null,
    2,
  )};\n`;

const listen = (dir: string, port: number) =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: async () => {
        const server = await createServer({
          root: dir,
          configFile: false,
          envDir: false,
          publicDir: deployment("public"),
          logLevel: "warn",
          clearScreen: false,
          server: { host: "127.0.0.1", port, strictPort: true },
          plugins: [
            cloudflare({
              persistState: { path: join(dir, "state") },
              remoteBindings: false,
              types: { generate: false },
            }),
          ],
        });

        try {
          return await server.listen();
        } catch (error) {
          await server.close();
          throw error;
        }
      },
      catch: (cause) =>
        new LocalError({
          operation: "dev.listen",
          message: `Cannot start the local server on port ${port}: ${cause instanceof Error ? cause.message : String(cause)}. If the port is in use, pass --port.`,
          cause,
        }),
    }),
    (server) => Effect.promise(() => server.close()),
  );

export const dev = Effect.fn("dev")(function* (options: DevOptions) {
  const fs = yield* FileSystem.FileSystem;
  const dir = resolve(options.dir);

  yield* fs
    .makeDirectory(dir, { recursive: true, mode: 0o700 })
    .pipe(Effect.mapError(devError("directory", `Cannot create ${dir}.`)));
  yield* fs
    .writeFileString(join(dir, "cloudflare.config.ts"), localConfigSource(options.port))
    .pipe(Effect.mapError(devError("config", `Cannot write ${dir}/cloudflare.config.ts.`)));
  yield* listen(dir, options.port);

  const url = `http://localhost:${options.port}`;

  return {
    url,
    mcp: `${url}/mcp`,
    feeds: `${url}${localFeedPath}`,
    dir,
  } satisfies DevServer;
});
