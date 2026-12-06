import { build } from "tsup";
import { build as bundle } from "esbuild";
import { build as viteBuild } from "vite";
import { runNpm } from "../packages/cli/src/npm.ts";
import { resolve } from "node:path";
import { Effect, FileSystem } from "effect";
import { NodeRuntime, NodeServices } from "@effect/platform-node";

NodeRuntime.runMain(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* Effect.tryPromise(() =>
      build({
        entry: { index: "packages/contracts/src/index.ts" },
        outDir: "packages/contracts/dist",
        format: ["esm"],
        target: "es2022",
        dts: true,
        external: ["effect"],
        clean: true,
        tsconfig: "tsconfig.json",
      }),
    );
    yield* Effect.tryPromise(() =>
      build({
        entry: { index: "packages/sdk/src/index.ts" },
        outDir: "packages/sdk/dist",
        format: ["esm"],
        target: "es2022",
        dts: true,
        noExternal: ["@podstead/contracts"],
        external: ["effect"],
        clean: true,
        tsconfig: "tsconfig.json",
      }),
    );
    yield* Effect.tryPromise(() =>
      build({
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
      }),
    );
    yield* fs.copy("packages/ui/src/style.css", "packages/ui/dist/style.css");
    yield* fs.writeFileString("packages/ui/dist/style.d.ts", "export {};\n");
    yield* fs.copy("scripts/check-ui.mjs", "packages/ui/dist/checks.mjs");
    yield* fs.makeDirectory("packages/ui/dist/guidance", { recursive: true });

    for (const name of ["ui-design", "ui-verification"]) {
      const guidance = (yield* fs.readFileString(`docs/${name}.md`)).replaceAll(
        "(../packages/",
        "(https://github.com/wking-io/podstead/blob/main/packages/",
      );

      yield* fs.writeFileString(`packages/ui/dist/guidance/${name}.md`, guidance);
    }

    for (const name of ["sdk", "ui"]) {
      yield* fs.copy("packages/contracts/dist/index.d.ts", `packages/${name}/dist/contracts.d.ts`);
      const path = `packages/${name}/dist/index.d.ts`;
      yield* fs.writeFileString(
        path,
        (yield* fs.readFileString(path)).replaceAll(
          /(['"])@podstead\/contracts\1/g,
          "'./contracts.js'",
        ),
      );
    }

    yield* Effect.tryPromise(() =>
      build({
        entry: { main: "packages/cli/src/main.ts", backup: "packages/cli/src/backup.ts" },
        outDir: "packages/cli/dist",
        format: ["esm"],
        target: "node24",
        noExternal: ["@podstead/contracts", "fast-xml-parser"],
        external: [
          "effect",
          "@effect/platform-node",
          "@modelcontextprotocol/server",
          "@modelcontextprotocol/ext-apps",
          "vite",
          "cross-spawn",
          "@podstead/installer",
        ],
        clean: true,
        tsconfig: "tsconfig.json",
      }),
    );
    yield* Effect.tryPromise(() =>
      build({
        entry: {
          index: "packages/installer/src/index.ts",
          main: "packages/installer/src/main.ts",
        },
        outDir: "packages/installer/dist",
        format: ["esm"],
        target: "node24",
        dts: true,
        external: [
          "effect",
          "@effect/platform-node",
          "alchemy",
          "@alchemy.run/cloudflare",
          "@distilled.cloud/cloudflare",
          "@cloudflare/vite-plugin",
          "vite",
        ],
        clean: true,
        tsconfig: "tsconfig.json",
      }),
    );
    yield* Effect.tryPromise(() => viteBuild({ configFile: "apps/task-ui/vite.config.ts" }));
    let html = yield* fs.readFileString("public/task/index.html");

    for (const match of html.matchAll(/<script[^>]*src="([^"]+)"[^>]*><\/script>/g)) {
      const js = yield* fs.readFileString(`public${match[1]}`);
      html = html.replace(
        match[0],
        () =>
          `<script type="module">${js.replaceAll(/<\/script/gi, String.raw`<\/script`)}</script>`,
      );
    }

    for (const match of html.matchAll(/<link[^>]*href="([^"]+\.css)"[^>]*>/g)) {
      const css = yield* fs.readFileString(`public${match[1]}`);
      html = html.replace(match[0], () => `<style>${css}</style>`);
    }

    yield* fs.writeFileString("public/task/inline.html", html);
    yield* Effect.tryPromise(() => viteBuild({ configFile: "apps/upload/vite.config.ts" }));
    const deploymentAssets = ".podstead/assets";
    yield* fs.remove(deploymentAssets, { recursive: true, force: true });
    yield* fs.makeDirectory(deploymentAssets, { recursive: true });
    yield* fs.copy("public/upload", `${deploymentAssets}/upload`);
    yield* fs.copy("public/_headers", `${deploymentAssets}/_headers`);
    yield* fs.makeDirectory("packages/installer/dist/deployment", { recursive: true });
    yield* Effect.tryPromise(() =>
      bundle({
        entryPoints: ["src/index.ts"],
        outfile: "packages/installer/dist/deployment/worker.js",
        bundle: true,
        format: "esm",
        platform: "browser",
        target: "es2022",
        external: ["cloudflare:workers", "node:*"],
        conditions: ["workerd", "worker", "browser"],
      }),
    );
    yield* Effect.tryPromise(() =>
      bundle({
        entryPoints: ["infra/stack.ts"],
        outfile: "packages/installer/dist/deployment/stack.js",
        bundle: true,
        format: "esm",
        platform: "node",
        target: "node24",
        packages: "external",
      }),
    );
    yield* fs.writeFileString(
      "packages/installer/dist/deployment/alchemy.run.mjs",
      `import {fileURLToPath} from 'node:url';\nimport {podcastStack} from './stack.js';\nimport {Effect} from 'effect';\nimport {NodeFileSystem} from '@effect/platform-node';\nexport default await Effect.runPromise(podcastStack(process.env.PODSTEAD_INSTALLATION ?? 'installation.local.json',fileURLToPath(new URL('./worker.js',import.meta.url)),fileURLToPath(new URL('./public',import.meta.url))).pipe(Effect.provide(NodeFileSystem.layer)));\n`,
    );
    yield* fs.remove("packages/installer/dist/deployment/public", { recursive: true, force: true });
    yield* fs.copy(deploymentAssets, "packages/installer/dist/deployment/public");
    yield* fs.copy("skills/podstead-migrate", "packages/cli/dist/skills/podstead-migrate");
    yield* fs.copy("packages/cli/workspace", "packages/cli/dist/workspace");
    yield* fs.makeDirectory("packages/cli/dist/packages", { recursive: true });

    for (const name of ["sdk", "ui"]) {
      yield* runNpm(`packages/${name}`, [
        "pack",
        "--ignore-scripts",
        "--pack-destination",
        resolve("packages/cli/dist/packages"),
      ]);
    }

    console.log("Built SDK, CLI, UI, installer, the upload page, and deployment artifacts.");
  }).pipe(Effect.provide(NodeServices.layer)),
);
