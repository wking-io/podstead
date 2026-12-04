import { parseArgs as parseNodeArgs } from "node:util";
import { Effect } from "effect";
import { restoreMetadata } from "../packages/cli/dist/backup.js";
import { resolveConnection, runScript } from "./connection.mjs";

const usage =
  "Usage: npm run restore -- <CONTROL_PLANE_URL> <BACKUP_DIR> [--dry-run] [--show <slug>]";

function parseArgs(argv) {
  let parsed;

  try {
    parsed = parseNodeArgs({
      args: argv,
      allowPositionals: true,
      options: {
        "dry-run": { type: "boolean", default: false },
        show: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch {
    throw new Error(usage);
  }

  const { show, help } = parsed.values;

  if (help || parsed.positionals.length !== 2 || show === "") {
    throw new Error(usage);
  }

  return {
    rawUrl: parsed.positionals[0],
    directory: parsed.positionals[1],
    dryRun: parsed.values["dry-run"] ?? false,
    show,
  };
}

runScript(
  Effect.gen(function* () {
    const { rawUrl, ...options } = yield* Effect.try({
      try: () => parseArgs(process.argv.slice(2)),
      catch: (error) => (error instanceof Error ? error : new Error(usage)),
    });

    yield* restoreMetadata(yield* resolveConnection(rawUrl, usage), options);
  }),
);
