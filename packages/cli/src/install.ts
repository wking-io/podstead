import { Effect, FileSystem } from "effect";
import { ChildProcess } from "effect/process";
import { resolve } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { readInstallation } from "../../../infra/config";
import { verifyInstallationHealth } from "./health";
import { LocalError } from "./errors";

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

export const install = Effect.fn(function* (options: {
  file: string;
  plan: boolean;
  yes?: boolean;
  noInput?: boolean;
  stack?: string;
  validateOnly?: boolean;
}) {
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
  const config = yield* readInstallation(file);

  if (options.validateOnly) {
    return {
      validated: true,
      name: config.name,
      stage: config.stage,
      adoption: config.adopt,
      livePlan: false,
    };
  }

  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(".r2cast", { recursive: true, mode: 0o700 });

  return yield* Effect.acquireUseRelease(
    fs
      .writeFileString(".r2cast/install.lock", `${process.pid}\n`, { flag: "wx", mode: 0o600 })
      .pipe(
        Effect.catchReason("PlatformError", "AlreadyExists", () =>
          Effect.fail(
            new LocalError({
              operation: "installation.lock",
              message:
                "Another installation may be running. Verify its process before removing .r2cast/install.lock.",
            }),
          ),
        ),
      ),
    () =>
      Effect.scoped(
        Effect.gen(function* () {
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
            env: { PODSTEAD_INSTALLATION: file },
            forceKillAfter: 2000,
          });

          state = transitionInstallation(state, { type: "exited", code: yield* child.exitCode });

          if (state.status === "checking") {
            state = yield* verifyInstallationHealth(`https://${config.studioHost}`).pipe(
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

          return {
            applied: state.status === "ready",
            planned: state.status === "planned",
            name: config.name,
            stage: config.stage,
            health:
              state.status === "ready"
                ? "MCP discovery and owner route protection verified"
                : undefined,
          };
        }),
      ),
    () => fs.remove(".r2cast/install.lock").pipe(Effect.orDie),
  );
});
