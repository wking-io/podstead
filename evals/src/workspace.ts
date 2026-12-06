import { chmod, copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { URL, fileURLToPath } from "node:url";
import type { Scenario } from "./scenario.ts";
import type { TraceEvent } from "./trace.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

export type Workspace = {
  readonly dir: string;
  readonly config: string;
  readonly env: NodeJS.ProcessEnv;
  drainUiOpens(turn: number): Promise<Array<TraceEvent>>;
};

const shim = `#!/bin/sh
printf '%s\\t%s\\n' "$(basename "$0")" "$*" >> "$PODSTEAD_EVAL_UI_LOG"
`;

async function copyFixture(dir: string, fixture: Scenario["setup"]["fixtures"][number]) {
  const from = resolve(repoRoot, fixture.from);
  const to = resolve(dir, fixture.to);

  if (!to.startsWith(`${dir}/`)) {
    throw new Error(`Fixture target ${fixture.to} is outside the workspace.`);
  }

  await mkdir(dirname(to), { recursive: true });

  if (from.endsWith(".base64")) {
    await writeFile(to, Buffer.from((await readFile(from, "utf8")).trim(), "base64"));
  } else {
    await copyFile(from, to);
  }
}

export async function createWorkspace(scenario: Scenario): Promise<Workspace> {
  const root = await mkdtemp(join(tmpdir(), `podstead-eval-${scenario.id}-`));
  const dir = join(root, "work");
  const bin = join(root, "bin");
  const log = join(root, "ui-open.log");
  await mkdir(dir, { recursive: true });
  await mkdir(bin, { recursive: true });
  await writeFile(log, "");

  for (const name of ["open", "xdg-open", "sensible-browser"]) {
    await writeFile(join(bin, name), shim);
    await chmod(join(bin, name), 0o755);
  }

  for (const fixture of scenario.setup.fixtures) {
    await copyFixture(dir, fixture);
  }

  let seen = 0;

  return {
    dir,
    config: root,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      BROWSER: join(bin, "xdg-open"),
      PODSTEAD_EVAL_UI_LOG: log,
    },
    async drainUiOpens(turn) {
      const lines = (await readFile(log, "utf8")).split("\n").filter(Boolean);
      const fresh = lines.slice(seen);
      seen = lines.length;

      return fresh.map((line) => {
        const [via, url = ""] = line.split("\t");

        return { kind: "ui-open", turn, url, via };
      });
    },
  };
}
