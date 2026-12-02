import { fileURLToPath } from "node:url";
import { tsImport } from "tsx/esm/api";

const { install } = await tsImport("../packages/cli/src/install.ts", import.meta.url);

const args = process.argv.slice(2);

const option = (name, fallback) => {
  const i = args.indexOf(name);

  return i >= 0 ? args[i + 1] : fallback;
};

try {
  console.log(
    await install({
      file: option("--file", "installation.local.json"),
      plan: args.includes("--plan"),
      yes: args.includes("--yes"),
      noInput: args.includes("--no-input"),
      validateOnly: args.includes("--validate"),
      stack: fileURLToPath(new URL("../alchemy.run.ts", import.meta.url)),
    }),
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
