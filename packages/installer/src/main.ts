#!/usr/bin/env node
import { Effect, Schema } from "effect";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import pkg from "../package.json" with { type: "json" };
import { install } from "./install";

const args = process.argv.slice(2);

const flags: Record<string, string | true | undefined> = {};

for (let i = 0; i < args.length; i++) {
  const arg = args[i];

  if (arg === "-h") {
    flags.help = true;
  } else if (arg === "-v") {
    flags.version = true;
  } else if (arg.startsWith("--")) {
    const [name, ...rest] = arg.slice(2).split("=");
    flags[name] = rest.length
      ? rest.join("=")
      : ["help", "version", "json", "plan", "yes", "no-input", "validate"].includes(name)
        ? true
        : args[i + 1] && !args[i + 1].startsWith("-")
          ? args[++i]
          : true;
  }
}

const option = (name: string, fallback: string) => {
  const value = flags[name];

  return Schema.is(Schema.String)(value) ? value : fallback;
};

const output = <T>(value: T) =>
  process.stdout.write(JSON.stringify(value, null, flags.json ? undefined : 2) + "\n");

const helpText = [
  "Usage: podstead-install [options]",
  "",
  "Deploy or validate a Podstead Cloudflare installation using Alchemy.",
  "",
  "Options:",
  "  --file FILE     Installation JSON path (default: installation.local.json)",
  "  --validate      Validate installation configuration without remote changes",
  "  --plan          Preview infrastructure changes without applying",
  "  --yes           Accept reviewed apply confirmation non-interactively",
  "  --no-input      Disable interactive prompts",
  "  --json          Format output as compact JSON",
  "  -v, --version   Print version",
  "  -h, --help      Show this help message",
].join("\n");

const main = Effect.gen(function* () {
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
        process.stderr.write(`${message}\n`);
        process.exitCode = 1;
      },
    }),
  ),
  { disableErrorReporting: true },
);
