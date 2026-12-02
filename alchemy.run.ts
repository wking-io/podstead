import { Effect } from "effect";
import { NodeFileSystem } from "@effect/platform-node";
import { podcastStack } from "./infra/stack";

export default await Effect.runPromise(
  podcastStack(
    process.env.PODSTEAD_INSTALLATION ?? "installation.local.json",
    "./src/index.ts",
    "./.podstead/assets",
  ).pipe(Effect.provide(NodeFileSystem.layer)),
);
