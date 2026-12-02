import { Effect, Schema } from "effect";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { prepareArtifacts, validateSource, verifyArtifacts } from "./release/artifacts.ts";
import { publishArtifacts } from "./release/registry.ts";

const Arguments = Schema.Union([
  Schema.Tuple([Schema.Literal("validate"), Schema.String]),
  Schema.Tuple([Schema.Literal("prepare"), Schema.String, Schema.String]),
  Schema.Tuple([Schema.Literal("verify"), Schema.String]),
  Schema.Tuple([Schema.Literal("publish"), Schema.String]),
]);

NodeRuntime.runMain(
  Effect.gen(function* () {
    const args = yield* Schema.decodeUnknownEffect(Arguments)(process.argv.slice(2));

    switch (args[0]) {
      case "validate":
        return yield* validateSource(args[1]);
      case "prepare":
        return yield* prepareArtifacts(args[1], args[2]);
      case "verify":
        return yield* verifyArtifacts(args[1]);
      case "publish":
        return yield* publishArtifacts(args[1]);
    }
  }).pipe(Effect.provide(NodeServices.layer)),
);
