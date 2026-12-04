import { Effect, FileSystem, Option } from "effect";
import { resolve, relative, sep, isAbsolute } from "node:path";
import { LocalError } from "./errors";

const isInside = (boundary: string, path: string) => {
  const rel = relative(boundary, path);

  return !!rel && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

export const outsideUploadRoot = (root: string, path: string) =>
  new LocalError({
    operation: "file.open",
    message: `File must be inside the upload root (${root}); looked for ${path}`,
    code: "Validation",
  });

export const uploadRootPath = Effect.fn(function* (root: string, file: string, cwd?: string) {
  const fs = yield* FileSystem.FileSystem;

  const boundary = yield* fs.realPath(root).pipe(
    Effect.catchReason("PlatformError", "NotFound", () =>
      Effect.fail(
        new LocalError({
          operation: "file.open",
          message: `Upload root not found: ${resolve(root)}`,
          code: "Validation",
        }),
      ),
    ),
  );

  return resolve(cwd && (cwd === boundary || isInside(boundary, cwd)) ? cwd : boundary, file);
});

export const checkedFile = Effect.fn(function* (root: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  const boundary = yield* fs.realPath(root);
  const path = yield* fs.realPath(resolve(boundary, file));

  if (!isInside(boundary, path)) {
    return yield* Effect.fail(outsideUploadRoot(boundary, resolve(boundary, file)));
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
