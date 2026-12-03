import spawn from "cross-spawn";
import { Deferred, Effect } from "effect";
import { ChildProcess } from "effect/process";
import { formatFileSize } from "@podstead/contracts";
import { LocalError } from "./errors.ts";

const npmOutputMaxBytes = 4 * 1000 ** 2;

export function runNpm(directory: string, args: Array<string>) {
  return Effect.scoped(
    Effect.gen(function* () {
      const closed = Deferred.makeUnsafe<void>();

      const child = yield* Effect.acquireRelease(
        Effect.try({
          try: () => {
            const process = spawn("npm", args, {
              cwd: directory,
              stdio: ["ignore", "pipe", "pipe"],
              detached: globalThis.process.platform !== "win32",
              env: { ...globalThis.process.env, npm_config_fund: "false" },
            });

            process.once("close", () => Deferred.doneUnsafe(closed, Effect.void));

            return process;
          },
          catch: (cause) =>
            new LocalError({ operation: "npm", message: "Cannot start npm.", cause }),
        }),
        (child) => {
          if (!child.pid || Deferred.isDoneUnsafe(closed)) {
            return Effect.void;
          }

          if (process.platform === "win32") {
            return ChildProcess.make("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
              stdout: "ignore",
              stderr: "ignore",
            }).pipe(
              Effect.flatMap((child) => child.exitCode),
              Effect.scoped,
              Effect.ignore,
              Effect.andThen(Deferred.await(closed)),
            );
          }

          const pid = child.pid;

          return Effect.sync(() => {
            try {
              process.kill(-pid, "SIGKILL");
            } catch {
              child.kill("SIGKILL");
            }
          }).pipe(Effect.andThen(Deferred.await(closed)));
        },
      );

      return yield* Effect.callback<{ stdout: string; stderr: string }, LocalError>((resume) => {
        const output = { stdout: "", stderr: "" };
        let bytes = 0;

        for (const stream of ["stdout", "stderr"] as const) {
          child[stream]?.setEncoding("utf8");
          child[stream]?.on("data", (chunk: string) => {
            bytes += Buffer.byteLength(chunk);

            if (bytes > npmOutputMaxBytes) {
              resume(
                Effect.fail(
                  new LocalError({
                    operation: "npm",
                    message: `npm output exceeded ${formatFileSize(npmOutputMaxBytes)}.`,
                  }),
                ),
              );
            } else {
              output[stream] += chunk;
            }
          });
        }

        child.once("error", (cause) =>
          resume(
            Effect.fail(
              new LocalError({
                operation: "npm",
                message: "Cannot run npm.",
                cause,
              }),
            ),
          ),
        );
        child.once("close", (code, signal) =>
          resume(
            code === 0
              ? Effect.succeed(output)
              : Effect.fail(
                  new LocalError({
                    operation: "npm",
                    message: `npm exited with ${signal ?? code}.\n${output.stdout}${output.stderr}`,
                  }),
                ),
          ),
        );
      });
    }),
  );
}
