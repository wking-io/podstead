import { Effect, FileSystem, Predicate } from "effect";
import { createServer as createProbe } from "node:net";
import { join, resolve } from "node:path";
import { URL, fileURLToPath } from "node:url";
import pkg from "../package.json" with { type: "json" };
import { LocalError } from "./errors";
import { localFeedPath, localWorker, localWorkerExports, localWorkerName } from "./local-worker";

type DevOptions = {
  readonly dir: string;
  readonly port: number;
};

type DevServer = {
  readonly url: string;
  readonly mcp: string;
  readonly feeds: string;
  readonly dir: string;
};

const deploymentDir = fileURLToPath(new URL("./deployment", import.meta.url));

const devError = (operation: string, message: string) => (cause: unknown) =>
  new LocalError({ operation: `dev.${operation}`, message, cause });

const localPackage = { private: true, type: "module" };

const localConfigSource = (port: number, deployment: string) =>
  `export default ${JSON.stringify(
    {
      worker: {
        name: localWorkerName,
        entrypoint: join(deployment, "worker.js"),
        exports: localWorkerExports,
        ...localWorker(localWorkerName, port),
      },
    },
    null,
    2,
  )};\n`;

const errorCode = (cause: unknown) =>
  Predicate.hasProperty(cause, "code") ? cause.code : undefined;

const portAvailable = (port: number) =>
  Effect.callback<void, LocalError>((resume) => {
    const probe = createProbe();
    probe.once("error", (cause) =>
      resume(
        Effect.fail(
          errorCode(cause) === "EADDRINUSE"
            ? new LocalError({
                operation: "dev.port",
                message: `Port ${port} is already in use. Stop the other server or pass --port.`,
                cause,
              })
            : new LocalError({
                operation: "dev.port",
                message: `Cannot start the local server: ${cause.message}`,
                cause,
              }),
        ),
      ),
    );
    probe.listen(port, "127.0.0.1", () => probe.close(() => resume(Effect.void)));

    return Effect.sync(() => probe.close());
  });

const devPackages = ["vite", "@cloudflare/vite-plugin"] as const;

export const devInstallCommand = `npm i -D ${devPackages
  .map((name) => `${name}@${pkg.devDependencies[name]}`)
  .join(" ")}`;

const loadDevPackages = Effect.tryPromise({
  try: () => Promise.all([import("vite"), import("@cloudflare/vite-plugin")]),
  catch: (cause) =>
    new LocalError({
      operation: "dev.dependencies",
      message:
        errorCode(cause) === "ERR_MODULE_NOT_FOUND"
          ? `The local server needs packages the installer does not download by default. Run \`${devInstallCommand}\` in this directory, then try again.`
          : `Cannot load the local server packages: ${cause instanceof Error ? cause.message : String(cause)}`,
      cause,
    }),
});

type DevPackages = Effect.Success<typeof loadDevPackages>;

const listen = (
  [{ createServer }, { cloudflare }]: DevPackages,
  dir: string,
  deployment: string,
  port: number,
) =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: async () => {
        const server = await createServer({
          root: dir,
          configFile: false,
          envDir: false,
          publicDir: join(deployment, "public"),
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
          message: `Cannot start the local server: ${cause instanceof Error ? cause.message : String(cause)}`,
          cause,
        }),
    }),
    (server) => Effect.promise(() => server.close()),
  );

export const dev = Effect.fn("dev")(function* (options: DevOptions) {
  const fs = yield* FileSystem.FileSystem;
  const packages = yield* loadDevPackages;
  const requested = resolve(options.dir);

  yield* fs
    .makeDirectory(requested, { recursive: true, mode: 0o700 })
    .pipe(Effect.mapError(devError("directory", `Cannot create ${requested}.`)));

  const dir = yield* fs
    .realPath(requested)
    .pipe(Effect.mapError(devError("directory", `Cannot resolve ${requested}.`)));

  const deployment = yield* fs
    .realPath(deploymentDir)
    .pipe(Effect.mapError(devError("deployment", `Cannot find ${deploymentDir}.`)));

  yield* fs
    .writeFileString(join(dir, "package.json"), `${JSON.stringify(localPackage)}\n`, {
      flag: "wx",
    })
    .pipe(
      Effect.catchReason("PlatformError", "AlreadyExists", () => Effect.void),
      Effect.mapError(devError("config", `Cannot write ${dir}/package.json.`)),
    );
  yield* fs
    .writeFileString(join(dir, "cloudflare.config.ts"), localConfigSource(options.port, deployment))
    .pipe(Effect.mapError(devError("config", `Cannot write ${dir}/cloudflare.config.ts.`)));
  yield* portAvailable(options.port);
  yield* listen(packages, dir, deployment, options.port);

  const url = `http://localhost:${options.port}`;

  return {
    url,
    mcp: `${url}/mcp`,
    feeds: `${url}${localFeedPath}`,
    dir,
  } satisfies DevServer;
});
