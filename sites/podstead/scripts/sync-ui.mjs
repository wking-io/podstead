// The shared R2cast foundation owns these files. This snapshot makes the Site
// source repository self-contained; edit upstream, then run npm run sync:ui.
import { copyFile, readFile, writeFile, mkdir } from "node:fs/promises";

const destination = new URL("../packages/ui/src/", import.meta.url);

// scripts/ is one level below the Site root, which is two below R2cast.
const source = new URL("../../../packages/ui/src/", import.meta.url);

await mkdir(destination, { recursive: true });

for (const name of ["composition.tsx", "style.css", "registry.ts"]) {
  await copyFile(new URL(name, source), new URL(name, destination));
}

const actions = await readFile(new URL("task-action.ts", source), "utf8");

const types = actions.slice(
  actions.indexOf("export type TaskNotice"),
  actions.indexOf("export function actionFailure"),
);

await writeFile(
  new URL("task-action.ts", destination),
  "// Generated public feedback types from R2cast.\n" + types.trimEnd() + "\n",
);

process.stdout.write(
  "Synced the shared R2cast composition, styles, registry, and feedback types.\n",
);
