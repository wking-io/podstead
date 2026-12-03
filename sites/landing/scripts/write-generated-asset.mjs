import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeFileSystem } from "@effect/platform-node";
import { Effect, FileSystem, Predicate } from "effect";

export function writeGeneratedAsset(file, content) {
  const path = fileURLToPath(file);
  const bytes = Buffer.from(content);

  return Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;

      const current = yield* fs.readFile(path).pipe(
        Effect.catchTag("PlatformError", (error) =>
          Predicate.isTagged(error.reason, "NotFound")
            ? Effect.succeed(undefined)
            : Effect.fail(error),
        ),
      );

      if (current && bytes.equals(current)) {
        return;
      }

      const temporary = yield* fs.makeTempFileScoped({ directory: dirname(path) });
      yield* fs.writeFile(temporary, bytes);
      yield* fs.rename(temporary, path);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
}
