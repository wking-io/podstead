import { podcastStack } from "./infra/stack";

export default podcastStack(
  process.env.PODSTEAD_INSTALLATION ?? "installation.local.json",
  "./src/index.ts",
  "./.podstead/assets",
);
