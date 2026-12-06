#!/usr/bin/env node
import { Effect, FileSystem, Predicate, Schema } from "effect";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import installationExample from "../../../infra/installation.example.json" with { type: "json" };
import pkg from "../package.json" with { type: "json" };
import { LocalError } from "./errors";
import { dev } from "./dev";
import { install } from "./install";
import { login } from "./login";
import { fillOwnerEmail } from "./owner-email";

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

const valueFlags = new Set(["file", "dir", "port", "account-id"]);

const commandFlags = {
  dev: new Set(["help", "version", "json", "dir", "port"]),
  init: new Set(["help", "json"]),
  login: new Set(["help", "json", "account-id"]),
};

type Command = keyof typeof commandFlags;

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

type Flags = Record<string, string | true | undefined>;

const misplacedFlag = (command: Command | undefined, flags: Flags) => {
  const misplaced = Object.keys(flags).find((name) =>
    command ? !commandFlags[command].has(name) : ["dir", "port", "account-id"].includes(name),
  );

  if (!misplaced) {
    return undefined;
  }

  return command
    ? `Flag --${misplaced} does not apply to ${command}. Use --help.`
    : `Flag --${misplaced} only applies to ${misplaced === "account-id" ? "login" : "dev"}. Use --help.`;
};

const parseArgs = (argv: ReadonlyArray<string>) => {
  const flags: Flags = {};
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

const argv = process.argv.slice(2);

const command = Schema.is(Schema.Literals(["dev", "init", "login"]))(argv[0]) ? argv[0] : undefined;

const parsedArgs = parseArgs(command ? argv.slice(1) : argv);

const { flags } = parsedArgs;

const argError = parsedArgs.error ?? misplacedFlag(command, flags);

const option = (name: string, fallback: string) => {
  const value = flags[name];

  return Schema.is(Schema.String)(value) ? value : fallback;
};

const output = <T>(value: T) =>
  process.stdout.write(JSON.stringify(value, null, flags.json ? undefined : 2) + "\n");

const initUsage = "podstead-install init";

const devUsage = "podstead-install dev [--dir DIR] [--port PORT] [--json]";

const loginUsage = "podstead-install login [--account-id ID] [--json]";

const helpText = [
  `Usage: ${initUsage}`,
  `       ${loginUsage}`,
  "       podstead-install [options]",
  `       ${devUsage}`,
  "",
  "Use init to create installation.local.json without overwriting an existing file.",
  "Use login to sign in to Cloudflare with one link before planning.",
  "Use options to deploy or validate a Podstead Cloudflare installation using Alchemy.",
  "Use dev to run a local Podstead server on this computer.",
  "",
  "Commands:",
  "  init            Create installation.local.json in the current directory",
  "  login           Sign in to Cloudflare with one link and the permissions Podstead needs",
  "    --account-id ID  Cloudflare account to use when the login can see several",
  "  dev             Run a local server with local sign-in and local media",
  "    --dir DIR     Folder for local config and data (default: .podstead/local)",
  "    --port PORT   Port to listen on (default: 8787)",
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

const commandHelp = {
  init: [
    `Usage: ${initUsage}`,
    "",
    "Create installation.local.json in the current directory. An existing file is never overwritten.",
    "",
    "Options:",
    "  -h, --help      Show this help message",
  ],
  login: [
    `Usage: ${loginUsage}`,
    "",
    "Sign in to Cloudflare for planning and deploying. Prints one link; open it, approve,",
    "and the command finishes on its own. The link expires after 5 minutes.",
    "Saves the sign-in to the current Alchemy profile (ALCHEMY_PROFILE or default).",
    "",
    "Options:",
    "  --account-id ID Use this account when the login can see several",
    "  --json          Print one JSON line for the link and one when connected",
    "  -h, --help      Show this help message",
  ],
  dev: [
    `Usage: ${devUsage}`,
    "",
    "Run a local Podstead server with local sign-in and local media.",
    "",
    "Options:",
    "  --dir DIR       Folder for local config and data (default: .podstead/local)",
    "  --port PORT     Port to listen on (default: 8787)",
    "  --json          Print the server details as compact JSON",
    "  -h, --help      Show this help message",
  ],
};

const helpJson = (selected: Command | undefined) =>
  selected
    ? {
        usage: { dev: devUsage, init: initUsage, login: loginUsage }[selected],
        version: pkg.version,
      }
    : {
        usage: "podstead-install [--file FILE] [--validate | --plan] [--yes] [--no-input]",
        devUsage,
        version: pkg.version,
        init: initUsage,
        login: loginUsage,
      };

const runDev = Effect.gen(function* () {
  const port = Number(option("port", "8787"));

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    return yield* Effect.fail(
      new LocalError({
        operation: "args",
        message: "Port must be a whole number from 1 to 65,535.",
        code: "Validation",
      }),
    );
  }

  const server = yield* dev({ dir: option("dir", ".podstead/local"), port });

  if (flags.json) {
    output(server);
  } else {
    process.stdout.write(
      [
        `Podstead is running at ${server.url}`,
        `MCP:   ${server.mcp}`,
        `Feeds: ${server.feeds}`,
        `Data:  ${server.dir}`,
        "",
        `Connect the CLI with: podstead connect ${server.url}`,
        "Press Ctrl+C to stop.",
        "",
      ].join("\n"),
    );
  }

  return yield* Effect.never;
});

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

type ConnectedAccount = { email: string | null };

const runLogin = Effect.gen(function* () {
  const connected: ConnectedAccount = { email: null };

  yield* login({
    accountId: Schema.is(Schema.String)(flags["account-id"]) ? flags["account-id"] : undefined,
    report: (event) => {
      if (flags.json) {
        output(event);
      } else if (event.event === "authorize") {
        process.stdout.write(
          [
            "Open this link to let Podstead's installer use your Cloudflare account:",
            "",
            `  ${event.url}`,
            "",
            `Confirm the code ${event.code} on that page. Waiting up to ${Math.round(event.expiresInSeconds / 60)} minutes...`,
            "",
          ].join("\n"),
        );
      } else {
        process.stdout.write(
          `Connected to Cloudflare account ${event.account.name} (${event.account.id}) in Alchemy profile "${event.profile}". Next: npx podstead-install --plan\n`,
        );
      }

      if (event.event === "connected") {
        connected.email = event.email;
      }
    },
  });

  const { email } = connected;

  if (email && (yield* fillOwnerEmail(option("file", "installation.local.json"), email))) {
    const message = `Set ownerEmail to ${email}, your Cloudflare account email. Change it in installation.local.json if someone else owns the studio.`;

    if (flags.json) {
      output({ event: "ownerEmail", email });
    } else {
      process.stdout.write(`${message}\n`);
    }
  }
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
      output(helpJson(command));
    } else {
      process.stdout.write(`${command ? commandHelp[command].join("\n") : helpText}\n`);
    }

    return;
  }

  if (command === "dev") {
    return yield* runDev;
  }

  if (command === "init") {
    return yield* initializeInstallation;
  }

  if (command === "login") {
    return yield* runLogin;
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
  main.pipe(
    Effect.scoped,
    Effect.provide(NodeServices.layer),
    Effect.match({
      onSuccess: () => {},
      onFailure: (error) => {
        const message = error instanceof Error ? error.message : "Installation failed.";

        if (command === "login" && flags.json) {
          output({ event: "error", message });
        }

        process.stderr.write(`${message}\n`);
        process.exitCode = error instanceof LocalError && error.code === "Validation" ? 2 : 1;
      },
    }),
  ),
  { disableErrorReporting: true },
);
