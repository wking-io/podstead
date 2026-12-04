#!/usr/bin/env node
import { Effect, FileSystem, Predicate, Schema } from "effect";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import installationExample from "../../../infra/installation.example.json" with { type: "json" };
import pkg from "../package.json" with { type: "json" };
import { LocalError } from "./errors";
import { install } from "./install";

const booleanFlags = new Set([
  "help",
  "version",
  "json",
  "plan",
  "yes",
  "no-input",
  "validate",
  "confirm-media-host-change",
  "confirm-control-host-change",
]);

const valueFlags = new Set(["file"]);

const parseLongFlag = (arg: string, next: string | undefined) => {
  const [name, ...rest] = arg.slice(2).split("=");

  if (booleanFlags.has(name)) {
    return rest.length
      ? { name, consumedNext: false, error: `Flag --${name} does not accept a value. Use --help.` }
      : { name, value: true as const, consumedNext: false };
  }

  if (!valueFlags.has(name)) {
    return { name, consumedNext: false, error: `Unknown flag --${name}. Use --help.` };
  }

  if (rest.length) {
    const joined = rest.join("=");

    return !joined
      ? { name, consumedNext: false, error: `Flag --${name} requires a value.` }
      : { name, value: joined, consumedNext: false };
  }

  if (next && !next.startsWith("-")) {
    return { name, value: next, consumedNext: true };
  }

  return { name, consumedNext: false, error: `Flag --${name} requires a value.` };
};

const parseArgs = (argv: ReadonlyArray<string>) => {
  const flags: Record<string, string | true | undefined> = {};
  let error: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === "-h") {
      flags.help = true;
    } else if (arg === "-v") {
      flags.version = true;
    } else if (arg.startsWith("--")) {
      const parsed = parseLongFlag(arg, argv[i + 1]);

      if (parsed.error) {
        error ??= parsed.error;
      } else {
        flags[parsed.name] = parsed.value;

        if (parsed.consumedNext) {
          i++;
        }
      }
    } else if (arg.startsWith("-")) {
      error ??= `Unknown flag ${arg}. Use --help.`;
    } else {
      error ??= `Unexpected argument ${arg}. Use --help.`;
    }
  }

  return { flags, error };
};

const args = process.argv.slice(2);

const initialize = args.length === 1 && args[0] === "init";

const { flags, error: argError } = parseArgs(initialize ? [] : args);

const option = (name: string, fallback: string) => {
  const value = flags[name];

  return Schema.is(Schema.String)(value) ? value : fallback;
};

const output = <T>(value: T) =>
  process.stdout.write(JSON.stringify(value, null, flags.json ? undefined : 2) + "\n");

const helpText = [
  "Usage: podstead-install init",
  "       podstead-install [options]",
  "",
  "Use init to create installation.local.json without overwriting an existing file.",
  "Use options to deploy or validate a Podstead Cloudflare installation using Alchemy.",
  "",
  "Options:",
  "  --file FILE     Installation file (default: installation.local.json)",
  "  --validate      Check the installation file without changing anything",
  "  --plan          Show infrastructure changes without applying them",
  "  --yes           Apply the reviewed plan without asking",
  "  --no-input      Never prompt",
  "  --confirm-media-host-change",
  "                  Allow moving an installed mediaHost; old feed and audio URLs stop working",
  "  --confirm-control-host-change",
  "                  Allow moving an installed controlHost; MCP clients must reconnect",
  "  --json          Print compact JSON",
  "  -v, --version   Print version",
  "  -h, --help      Show this help message",
].join("\n");

const initializeInstallation = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const file = "installation.local.json";

  yield* fs
    .writeFileString(file, JSON.stringify(installationExample, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    })
    .pipe(
      Effect.mapError(
        (cause) =>
          new LocalError({
            operation: "installation.init",
            message: Predicate.isTagged(cause.reason, "AlreadyExists")
              ? "installation.local.json already exists. Edit it or run init in a different directory."
              : "Cannot create installation.local.json. Check that the current directory is writable.",
            cause,
          }),
      ),
    );

  process.stdout.write("Created installation.local.json. Edit it before planning a deployment.\n");
});

const main = Effect.gen(function* () {
  if (argError) {
    return yield* Effect.fail(
      new LocalError({ operation: "args", message: argError, code: "Validation" }),
    );
  }

  if (flags.version) {
    if (flags.json) {
      output({ version: pkg.version });
    } else {
      process.stdout.write(`${pkg.version}\n`);
    }

    return;
  }

  if (flags.help) {
    if (flags.json) {
      output({
        usage: "podstead-install [--file FILE] [--validate | --plan] [--yes] [--no-input]",
        version: pkg.version,
        init: "podstead-install init",
      });
    } else {
      process.stdout.write(`${helpText}\n`);
    }

    return;
  }

  output(
    yield* install({
      file: option("file", "installation.local.json"),
      plan: !!flags.plan,
      yes: !!flags.yes,
      noInput: !!flags["no-input"],
      validateOnly: !!flags.validate,
      confirmMediaHostChange: !!flags["confirm-media-host-change"],
      confirmControlHostChange: !!flags["confirm-control-host-change"],
    }),
  );
});

NodeRuntime.runMain(
  (initialize ? initializeInstallation : main).pipe(
    Effect.scoped,
    Effect.provide(NodeServices.layer),
    Effect.match({
      onSuccess: () => {},
      onFailure: (error) => {
        const message = error instanceof Error ? error.message : "Installation failed.";
        process.stderr.write(`${message}\n`);
        process.exitCode = error instanceof LocalError && error.code === "Validation" ? 2 : 1;
      },
    }),
  ),
  { disableErrorReporting: true },
);
