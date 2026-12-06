import { Effect, FileSystem, Option } from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import { resolve } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { readInstallation } from "../../../infra/config";
import { verifyInstallationHealth, verifyMediaHealth } from "./health";
import { CloudflareApi, checkHostnames } from "./hosts";
import { cloudflareIdentityProviderEnv, findCloudflareSignIn } from "./sign-in";
import { LocalError } from "./errors";

export type InstallOptions = {
  readonly file: string;
  readonly plan: boolean;
  readonly yes?: boolean;
  readonly noInput?: boolean;
  readonly stack?: string;
  readonly validateOnly?: boolean;
  readonly confirmMediaHostChange?: boolean;
  readonly confirmControlHostChange?: boolean;
};

export type InstallResult =
  | {
      readonly validated: true;
      readonly name: string;
      readonly stage: string;
      readonly livePlan: false;
    }
  | {
      readonly applied: boolean;
      readonly planned: boolean;
      readonly name: string;
      readonly stage: string;
      readonly health: string | undefined;
      readonly mcp?: string;
      readonly feeds?: string;
      readonly media?: "ready" | "activating";
      readonly next?: string;
    };

export type Installation =
  | { status: "planning" | "applying" | "checking" | "planned" | "ready" }
  | { status: "failed"; message: string };

export function transitionInstallation(
  state: Installation,
  event:
    { type: "exited"; code: number } | { type: "healthy" } | { type: "failed"; message: string },
): Installation {
  if (["planned", "ready", "failed"].includes(state.status)) {
    throw new Error(`Installation is already ${state.status}.`);
  }

  if (event.type === "failed") {
    return { status: "failed", message: event.message };
  }

  if (event.type === "exited" && (state.status === "planning" || state.status === "applying")) {
    if (event.code !== 0) {
      return {
        status: "failed",
        message: `Alchemy exited with status ${event.code}. State was retained; inspect the plan before retrying.`,
      };
    }

    return { status: state.status === "planning" ? "planned" : "checking" };
  }

  if (event.type === "healthy" && state.status === "checking") {
    return { status: "ready" };
  }

  throw new Error(`Cannot ${event.type} an installation in ${state.status}.`);
}

export function install(
  options: InstallOptions,
): Effect.Effect<InstallResult, LocalError, FileSystem.FileSystem | ChildProcessSpawner> {
  return Effect.gen(function* () {
    const [major, minor] = process.versions.node.split(".").map(Number);

    if (!((major === 24 && minor >= 22) || (major === 26 && minor >= 12))) {
      return yield* Effect.fail(
        new LocalError({
          operation: "installation.runtime",
          message: "Installation requires Node.js 24.22+ (24.x) or 26.12+ (26.x).",
        }),
      );
    }

    const file = resolve(options.file);

    const config = yield* readInstallation(file).pipe(
      Effect.mapError(
        (cause) =>
          new LocalError({
            operation: "installation.config",
            message: cause instanceof Error ? cause.message : "Invalid installation configuration.",
            cause,
          }),
      ),
    );

    if (options.validateOnly) {
      return {
        validated: true,
        name: config.name,
        stage: config.stage,
        livePlan: false,
      } satisfies InstallResult;
    }

    const fs = yield* FileSystem.FileSystem;
    yield* fs.makeDirectory(".podstead", { recursive: true, mode: 0o700 }).pipe(
      Effect.mapError(
        (cause) =>
          new LocalError({
            operation: "installation.directory",
            message: "Cannot create .podstead directory.",
            cause,
          }),
      ),
    );

    return yield* Effect.acquireUseRelease(
      fs
        .writeFileString(".podstead/install.lock", `${process.pid}\n`, { flag: "wx", mode: 0o600 })
        .pipe(
          Effect.catchReason("PlatformError", "AlreadyExists", () =>
            Effect.fail(
              new LocalError({
                operation: "installation.lock",
                message:
                  "Another installation may be running. Verify its process before removing .podstead/install.lock.",
              }),
            ),
          ),
          Effect.mapError((cause) =>
            cause instanceof LocalError
              ? cause
              : new LocalError({
                  operation: "installation.lock",
                  message: "Cannot create .podstead/install.lock.",
                  cause,
                }),
          ),
        ),
      () =>
        Effect.scoped(
          Effect.gen(function* () {
            yield* checkHostnames(config, {
              confirmMediaHostChange: !!options.confirmMediaHostChange,
              confirmControlHostChange: !!options.confirmControlHostChange,
            }).pipe(
              Effect.provide(CloudflareApi),
              Effect.mapError((cause) =>
                cause instanceof LocalError
                  ? cause
                  : new LocalError({
                      operation: "installation.hosts",
                      message: "Cannot load the Cloudflare credentials.",
                      cause,
                    }),
              ),
            );

            const cloudflareSignIn = yield* findCloudflareSignIn(config).pipe(
              Effect.provide(CloudflareApi),
              Effect.mapError((cause) =>
                cause instanceof LocalError
                  ? cause
                  : new LocalError({
                      operation: "installation.sign-in",
                      message: "Cannot load the Cloudflare credentials.",
                      cause,
                    }),
              ),
            );

            const alchemy = fileURLToPath(new URL("../bin/cli.js", import.meta.resolve("alchemy")));

            const stack =
              options.stack ??
              fileURLToPath(new URL("./deployment/alchemy.run.mjs", import.meta.url));

            const args = [
              alchemy,
              options.plan ? "plan" : "deploy",
              "--config",
              stack,
              "--stage",
              config.stage,
              ...(options.noInput ? ["--no-input"] : []),
              ...(!options.plan && options.yes ? ["--yes"] : []),
            ];

            let state: Installation = { status: options.plan ? "planning" : "applying" };

            const child = yield* ChildProcess.make(process.execPath, args, {
              stdin: "inherit",
              stdout: "inherit",
              stderr: "inherit",
              extendEnv: true,
              env: {
                PODSTEAD_INSTALLATION: file,
                [cloudflareIdentityProviderEnv]: Option.getOrElse(cloudflareSignIn, () => ""),
              },
              forceKillAfter: 2000,
            }).pipe(
              Effect.mapError(
                (cause) =>
                  new LocalError({
                    operation: "installation.deploy",
                    message: "Cannot start Alchemy.",
                    cause,
                  }),
              ),
            );

            const code = yield* child.exitCode.pipe(
              Effect.mapError(
                (cause) =>
                  new LocalError({
                    operation: "installation.deploy",
                    message: "Cannot read Alchemy exit status.",
                    cause,
                  }),
              ),
            );

            state = transitionInstallation(state, { type: "exited", code });

            if (state.status === "checking") {
              state = yield* verifyInstallationHealth(`https://${config.controlHost}`).pipe(
                Effect.match({
                  onSuccess: () => transitionInstallation(state, { type: "healthy" }),
                  onFailure: (error) =>
                    transitionInstallation(state, { type: "failed", message: error.message }),
                }),
              );
            }

            if (state.status === "failed") {
              return yield* Effect.fail(
                new LocalError({ operation: "installation.deploy", message: state.message }),
              );
            }

            const result = {
              applied: state.status === "ready",
              planned: state.status === "planned",
              name: config.name,
              stage: config.stage,
              health:
                state.status === "ready"
                  ? "Public DNS, MCP discovery and owner route protection verified"
                  : undefined,
            } satisfies InstallResult;

            if (state.status !== "ready") {
              return result;
            }

            const media = yield* verifyMediaHealth(`https://${config.mediaHost}`);

            const mediaNote =
              media === "ready"
                ? `https://${config.mediaHost}/ itself stays empty (404); each show's feed lives under /shows/<slug>/feed.xml.`
                : `${config.mediaHost} is still activating (Cloudflare returns 403, error 1014, until its certificate is ready). Feeds appear under /shows/<slug>/feed.xml once it answers 404 at /, usually within a few minutes. Wait for that before publishing.`;

            return {
              ...result,
              mcp: `https://${config.controlHost}/mcp`,
              feeds: `https://${config.mediaHost}/shows/<slug>/feed.xml`,
              media,
              next: `Ready to connect: ${config.controlHost} resolves and answers. Share https://${config.controlHost}/mcp now. ${mediaNote}`,
            } satisfies InstallResult;
          }),
        ),
      () => fs.remove(".podstead/install.lock").pipe(Effect.orDie),
    );
  });
}
