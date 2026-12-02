import { Effect, FileSystem, Option } from "effect";
import { resolve, relative, sep, isAbsolute } from "node:path";
import { LocalError } from "./errors";

export const checkedFile = Effect.fn(function* (root: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  const boundary = yield* fs.realPath(root);
  const path = yield* fs.realPath(resolve(boundary, file));
  const rel = relative(boundary, path);

  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return yield* Effect.fail(
      new LocalError({
        operation: "file.open",
        message: "File must be within the configured upload root.",
      }),
    );
  }

  const handle = yield* fs.open(path, { flag: "r", noFollow: process.platform !== "win32" });
  const stat = yield* handle.stat;

  if (stat.type !== "File") {
    return yield* Effect.fail(
      new LocalError({ operation: "file.open", message: "Upload requires a regular file." }),
    );
  }

  return {
    path,
    size: Number(stat.size),
    handle,
    modified: Option.getOrNull(stat.mtime)?.getTime(),
  };
});
