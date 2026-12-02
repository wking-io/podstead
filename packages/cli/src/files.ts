import { realpath, open } from "node:fs/promises";
import { constants } from "node:fs";
import { resolve, relative, sep, isAbsolute } from "node:path";

export async function checkedFile(root: string, file: string) {
  const boundary = await realpath(root);
  const path = await realpath(resolve(boundary, file));
  const rel = relative(boundary, path);

  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error("File must be within the configured upload root.");
  }

  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);

  try {
    const stat = await handle.stat();

    if (!stat.isFile()) {
      throw new Error("Upload requires a regular file.");
    }

    return { path, size: stat.size, handle, modified: stat.mtimeMs };
  } catch (error) {
    await handle.close();
    throw error;
  }
}
