import { fileURLToPath } from "node:url";
import ts from "typescript";
import { Effect, FileSystem } from "effect";
import { ChildProcess } from "effect/process";
import { NodeRuntime, NodeServices } from "@effect/platform-node";

NodeRuntime.runMain(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const child = yield* ChildProcess.make(
      process.execPath,
      ["../../node_modules/cf/bin/cf", "workers", "types"],
      {
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
        cwd: fileURLToPath(new URL("../apps/worker/", import.meta.url)),
        forceKillAfter: 2000,
      },
    );

    const code = yield* child.exitCode;

    if (code !== 0) {
      return yield* Effect.fail(new Error(`Cloudflare type generation failed: ${code}`));
    }

    const declarations = (yield* fs.readFileString(
      "apps/worker/.cloudflare/types/index.d.ts",
    )).replace('"../../cloudflare.config"', '"./apps/worker/cloudflare.config"');

    const source = ts.createSourceFile(
      "worker-configuration.d.ts",
      declarations,
      ts.ScriptTarget.Latest,
    );

    yield* fs.writeFileString(
      "worker-configuration.d.ts",
      ts.createPrinter({ removeComments: true }).printFile(source),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
