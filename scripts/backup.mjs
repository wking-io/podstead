import { parseArgs as parseNodeArgs } from "node:util";
import { Effect } from "effect";
import { backupMetadata } from "../packages/cli/dist/backup.js";
import { resolveConnection, runScript } from "./connection.mjs";

const usage = "Usage: npm run backup -- <CONTROL_PLANE_URL> [--out <dir>] [--show <slug>]";

function parseArgs(argv) {
  let parsed;

  try {
    parsed = parseNodeArgs({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: "string" },
        show: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch {
    throw new Error(usage);
  }

  const { out, show, help } = parsed.values;

  if (help || parsed.positionals.length !== 1 || out === "" || show === "") {
    throw new Error(usage);
  }

  return { rawUrl: parsed.positionals[0], out, show };
}

runScript(
  Effect.gen(function* () {
    const { rawUrl, out, show } = yield* Effect.try({
      try: () => parseArgs(process.argv.slice(2)),
      catch: (error) => (error instanceof Error ? error : new Error(usage)),
    });

    const result = yield* backupMetadata(yield* resolveConnection(rawUrl, usage), { out, show });

    if (result.collaborators === "skipped") {
      console.log(
        "Note: collaborator/grant metadata skipped (requires grants:manage owner permissions).",
      );
    }

    console.log(`Metadata saved to ${result.directory}. ${result.note}`);
  }),
);
