import { Effect } from "effect";
import { NodeServices, NodeRuntime } from "@effect/platform-node";
import { fileURLToPath } from "node:url";
import { tsImport } from "tsx/esm/api";

const args = process.argv.slice(2);

const option = (name, fallback) => {
  const i = args.indexOf(name);

  return i >= 0 ? args[i + 1] : fallback;
};

const main = Effect.gen(function* () {
  const { install } = yield* Effect.tryPromise(() =>
    tsImport("../packages/installer/src/install.ts", import.meta.url),
  );

  console.log(
    yield* install({
      file: option("--file", "installation.local.json"),
      plan: args.includes("--plan"),
      yes: args.includes("--yes"),
      noInput: args.includes("--no-input"),
      validateOnly: args.includes("--validate"),
      confirmMediaHostChange: args.includes("--confirm-media-host-change"),
      confirmControlHostChange: args.includes("--confirm-control-host-change"),
      stack: fileURLToPath(new URL("../alchemy.run.ts", import.meta.url)),
    }),
  );
}).pipe(
  Effect.scoped,
  Effect.provide(NodeServices.layer),
  Effect.match({
    onSuccess: () => {},
    onFailure: (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  }),
);

NodeRuntime.runMain(main);
