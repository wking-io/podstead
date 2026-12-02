import { build } from "../../../node_modules/esbuild/lib/main.js";
import { fileURLToPath } from "node:url";

await build({
  entryPoints: [fileURLToPath(new URL("../src/landing/index.js", import.meta.url))],
  outfile: fileURLToPath(new URL("../../landing/vendor/inkfield/dist/index.js", import.meta.url)),
  bundle: true,
  format: "esm",
  platform: "browser",
  minify: true,
});
