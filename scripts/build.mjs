import { build } from "tsup";
import { build as bundle } from "esbuild";
import { build as viteBuild } from "vite";
import { readFile, writeFile, mkdir, cp, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";

await build({
  entry: { index: "packages/contracts/src/index.ts" },
  outDir: "packages/contracts/dist",
  format: ["esm"],
  target: "es2022",
  dts: true,
  external: ["effect"],
  clean: true,
  tsconfig: "tsconfig.json",
});

await build({
  entry: { index: "packages/sdk/src/index.ts" },
  outDir: "packages/sdk/dist",
  format: ["esm"],
  target: "es2022",
  dts: true,
  noExternal: ["@podstead/contracts"],
  external: ["effect"],
  clean: true,
  tsconfig: "tsconfig.json",
});

await build({
  entry: { index: "packages/ui/src/index.tsx", registry: "packages/ui/src/registry.ts" },
  outDir: "packages/ui/dist",
  format: ["esm"],
  target: "es2022",
  dts: { resolve: ["@podstead/contracts"] },
  noExternal: ["@podstead/contracts"],
  external: ["react", "react-dom", "effect", "@cloudflare/kumo"],
  clean: true,
  tsconfig: "apps/task-ui/tsconfig.json",
  esbuildOptions(options) {
    options.jsx = "automatic";
  },
});

await cp("packages/ui/src/style.css", "packages/ui/dist/style.css");

await writeFile("packages/ui/dist/style.d.ts", "export {};\n");

await cp("scripts/check-ui.mjs", "packages/ui/dist/checks.mjs");

await mkdir("packages/ui/dist/guidance", { recursive: true });

for (const name of ["ui-design", "ui-verification"]) {
  const guidance = (await readFile(`docs/${name}.md`, "utf8")).replaceAll(
    "(../packages/",
    "(https://github.com/wking-io/podstead/blob/main/packages/",
  );

  await writeFile(`packages/ui/dist/guidance/${name}.md`, guidance);
}

for (const name of ["sdk", "ui"]) {
  await cp("packages/contracts/dist/index.d.ts", `packages/${name}/dist/contracts.d.ts`);
  const path = `packages/${name}/dist/index.d.ts`;
  await writeFile(
    path,
    (await readFile(path, "utf8")).replaceAll("'@podstead/contracts'", "'./contracts.js'"),
  );
}

await build({
  entry: { main: "packages/cli/src/main.ts" },
  outDir: "packages/cli/dist",
  format: ["esm"],
  target: "node24",
  noExternal: ["@podstead/contracts", "fast-xml-parser"],
  external: ["effect", "@modelcontextprotocol/server", "zod", "vite"],
  clean: true,
  tsconfig: "tsconfig.json",
});

await viteBuild({ configFile: "apps/task-ui/vite.config.ts" });

let html = await readFile("public/task/index.html", "utf8");

for (const match of html.matchAll(/<script[^>]*src="([^"]+)"[^>]*><\/script>/g)) {
  const js = await readFile(`public${match[1]}`, "utf8");
  html = html.replace(
    match[0],
    () => `<script type="module">${js.replaceAll(/<\/script/gi, String.raw`<\/script`)}</script>`,
  );
}

for (const match of html.matchAll(/<link[^>]*href="([^"]+\.css)"[^>]*>/g)) {
  const css = await readFile(`public${match[1]}`, "utf8");
  html = html.replace(match[0], () => `<style>${css}</style>`);
}

await writeFile("public/task/inline.html", html);

const deploymentAssets = ".r2cast/assets";

await rm(deploymentAssets, { recursive: true, force: true });

await mkdir(deploymentAssets, { recursive: true });

await cp("public/task", `${deploymentAssets}/task`, { recursive: true });

await cp("public/_headers", `${deploymentAssets}/_headers`);

await mkdir("packages/cli/dist/deployment", { recursive: true });

await bundle({
  entryPoints: ["src/index.ts"],
  outfile: "packages/cli/dist/deployment/worker.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  external: ["cloudflare:workers", "node:*"],
  conditions: ["workerd", "worker", "browser"],
});

await bundle({
  entryPoints: ["infra/stack.ts"],
  outfile: "packages/cli/dist/deployment/stack.js",
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node24",
  packages: "external",
});

await writeFile(
  "packages/cli/dist/deployment/alchemy.run.mjs",
  `import {fileURLToPath} from 'node:url';\nimport {podcastStack} from './stack.js';\nexport default podcastStack(process.env.PODSTEAD_INSTALLATION ?? 'installation.local.json',fileURLToPath(new URL('./worker.js',import.meta.url)),fileURLToPath(new URL('./public',import.meta.url)));\n`,
);

await cp(deploymentAssets, "packages/cli/dist/deployment/public", { recursive: true });

await cp("skills/podstead-migrate", "packages/cli/dist/skills/podstead-migrate", {
  recursive: true,
});

await cp("packages/cli/workspace", "packages/cli/dist/workspace", { recursive: true });

await mkdir("packages/cli/dist/packages", { recursive: true });

for (const name of ["sdk", "ui"]) {
  await promisify(execFile)(
    "npm",
    ["pack", "--ignore-scripts", "--pack-destination", resolve("packages/cli/dist/packages")],
    {
      cwd: `packages/${name}`,
    },
  );
}

console.log("Built SDK, CLI, UI, inline task resources, and deployment artifacts.");
