import { podcastStack } from "./infra/stack";

export default podcastStack(
  process.env.R2CAST_INSTALLATION ?? "installation.local.json",
  "./src/index.ts",
  "./.r2cast/assets",
);
