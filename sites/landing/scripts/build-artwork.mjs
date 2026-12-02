import { build } from "esbuild";
import { fileURLToPath } from "node:url";

await build({
  entryPoints: [fileURLToPath(new URL("../vendor/inkfield/src/landing/index.js", import.meta.url))],
  outfile: fileURLToPath(new URL("../vendor/inkfield/dist/index.js", import.meta.url)),
  bundle: true,
  format: "esm",
  platform: "browser",
  minify: true,
});
