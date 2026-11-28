import { makeStack } from "./infra/stack";
export default makeStack(
  process.env.R2CAST_INSTALLATION ?? "installation.local.json",
  "./src/index.ts",
  "./.r2cast/assets",
);
