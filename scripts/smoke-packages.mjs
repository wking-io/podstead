import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { runNpm } from "../packages/cli/src/npm.ts";
import { verifyStdio } from "../test/helpers/stdio.mjs";
import { verifyBackup } from "../test/helpers/backup.mjs";
import { Deferred, Effect, FileSystem, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { verifyArtifacts } from "./release/artifacts.ts";
import { NodeRuntime, NodeServices } from "@effect/platform-node";

const exec = Effect.fn(function* (command, args, options = {}) {
  const child = yield* ChildProcess.make(command, args, {
    cwd: options.cwd,
    env: options.env,
    extendEnv: true,
    stdin: "ignore",
  });

  const [stdout, stderr, code] = yield* Effect.all(
    [
      child.stdout.pipe(Stream.decodeText(), Stream.mkString),
      child.stderr.pipe(Stream.decodeText(), Stream.mkString),
      child.exitCode,
    ],
    { concurrency: "unbounded" },
  );

  if (code !== 0) {
    return yield* Effect.fail(new Error(command + " exited with " + code + "\n" + stdout + stderr));
  }

  return { stdout, stderr };
}, Effect.scoped);

const verifyInstallerArtifacts = Effect.fn(function* (directory, cli, installerBin) {
  const fs = yield* FileSystem.FileSystem;

  const cliManifest = JSON.parse(
    yield* fs.readFileString(join(directory, "node_modules/@podstead/cli/package.json")),
  );

  if (cliManifest.dependencies?.alchemy || cliManifest.dependencies?.["@alchemy.run/cloudflare"]) {
    throw new Error("@podstead/cli must not depend on Alchemy packages.");
  }

  yield* exec(process.execPath, [installerBin, "init"], { cwd: directory });
  const file = join(directory, "installation.local.json");

  const example = (yield* fs.readFileString(file)).replace(
    "owner@example.com",
    "edited@example.com",
  );

  assert.match(example, /edited@example\.com/);
  yield* fs.writeFileString(file, example);

  const refusal = yield* exec(process.execPath, [installerBin, "init"], { cwd: directory }).pipe(
    Effect.flip,
  );

  assert.match(String(refusal), /installation\.local\.json already exists/);
  assert.equal(yield* fs.readFileString(file), example);
  yield* exec(process.execPath, [installerBin, "--validate"], { cwd: directory });
  yield* exec(process.execPath, [cli, "install", "--validate"], { cwd: directory });
  yield* exec(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "const stack=await import('./node_modules/@podstead/installer/dist/deployment/alchemy.run.mjs');if(!stack.default)throw new Error('Missing stack');",
    ],
    {
      cwd: directory,
      env: { ...process.env, PODSTEAD_INSTALLATION: file },
    },
  );

  const cliInline = yield* fs.readFileString(
    join(directory, "node_modules/@podstead/cli/dist/task/inline.html"),
  );

  if (!cliInline.includes('<script type="module">')) {
    throw new Error("Missing CLI inline task artifact");
  }

  const assets = yield* fs.readFileString(
    join(directory, "node_modules/@podstead/installer/dist/deployment/public/task/inline.html"),
  );

  if (!assets.includes('<script type="module">')) {
    throw new Error("Missing inline task artifact");
  }

  const shipped = yield* fs.readDirectory(
    join(directory, "node_modules/@podstead/installer/dist/deployment/public"),
  );

  if (["index.html", "app.js", "style.css"].some((file) => shipped.includes(file))) {
    throw new Error("Deployment must not include the permanent admin dashboard.");
  }
});

const freePort = Effect.callback((resume) => {
  const server = createServer();
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resume(Effect.succeed(port)));
  });
});

const verifyLocalServer = Effect.fn(function* (directory, cli, installerBin) {
  const port = yield* freePort;
  const url = `http://localhost:${port}`;
  const profile = join(directory, "local-profile.json");

  const server = yield* ChildProcess.make(
    process.execPath,
    [installerBin, "dev", "--port", String(port), "--json"],
    { cwd: directory, extendEnv: true, stdin: "ignore", stderr: "inherit", forceKillAfter: 10_000 },
  );

  const ready = yield* Deferred.make();
  yield* server.stdout.pipe(
    Stream.decodeText(),
    Stream.splitLines,
    Stream.runForEach((line) =>
      line.startsWith("{") ? Deferred.succeed(ready, line) : Effect.void,
    ),
    Effect.forkScoped,
  );

  assert.deepEqual(JSON.parse(yield* Deferred.await(ready).pipe(Effect.timeout("90 seconds"))), {
    url,
    mcp: `${url}/mcp`,
    feeds: `${url}/local/shows/SLUG/feed.xml`,
    dir: join(
      yield* FileSystem.FileSystem.pipe(Effect.flatMap((fs) => fs.realPath(directory))),
      ".podstead/local",
    ),
  });

  const root = yield* Effect.tryPromise(() => fetch(`${url}/`).then((response) => response.json()));
  assert.equal(root.name, "Podstead");

  const run = (...args) =>
    exec(process.execPath, [cli, ...args, "--profile", profile], { cwd: directory });

  yield* run("connect", url);
  yield* run(
    "podcast",
    "create",
    "local-smoke",
    "--title",
    "Local Smoke",
    "--key",
    "create-local-smoke",
  );
  const show = JSON.parse((yield* run("podcast", "get", "local-smoke")).stdout);
  assert.equal(show.feedUrl, `${url}/local/shows/local-smoke/feed.xml`);

  const fs = yield* FileSystem.FileSystem;
  yield* fs.writeFileString(join(directory, "show.json"), JSON.stringify({ author: "Smoke" }));

  const update = [
    "podcast",
    "update",
    "local-smoke",
    "--file",
    "show.json",
    "--key",
    "update-local",
  ];

  const saved = (yield* run(...update)).stdout;
  assert.equal(JSON.parse(saved).revision, show.show.revision + 1);
  assert.equal((yield* run(...update)).stdout, saved);
  yield* fs.writeFileString(join(directory, "show.json"), JSON.stringify({ author: "Other" }));
  assert.match(
    String(yield* run(...update).pipe(Effect.flip)),
    /already used with different input/,
  );
}, Effect.scoped);

NodeRuntime.runMain(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const root = process.cwd();

    const makeConsumerDirectory =
      process.env.RUNNER_ENVIRONMENT === "github-hosted"
        ? fs.makeTempDirectory
        : fs.makeTempDirectoryScoped;

    const directory = yield* makeConsumerDirectory({
      directory: tmpdir(),
      prefix: "podstead consumer-",
    });

    const tarballs = [];

    if (process.env.PODSTEAD_RELEASE_DIRECTORY) {
      const artifactDirectory = resolve(process.env.PODSTEAD_RELEASE_DIRECTORY);
      const manifest = yield* verifyArtifacts(artifactDirectory);
      tarballs.push(...manifest.packages.map((pkg) => join(artifactDirectory, pkg.filename)));
    } else {
      for (const name of ["sdk", "ui", "cli", "installer"]) {
        const { stdout } = yield* runNpm(resolve("packages", name), [
          "pack",
          "--json",
          "--pack-destination",
          directory,
        ]);

        const packed = JSON.parse(stdout)[0];

        for (const required of ["README.md", "LICENSE"]) {
          if (!packed.files.some((file) => file.path === required)) {
            throw new Error(`${name} package is missing ${required}.`);
          }
        }

        tarballs.push(join(directory, packed.filename));
      }
    }

    yield* fs.writeFileString(
      join(directory, "package.json"),
      JSON.stringify({ type: "commonjs", private: true }),
    );
    yield* runNpm(directory, [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      ...tarballs,
      "@cloudflare/vite-plugin@2.0.0-rc.9",
      "@types/react@19.3.3",
      "@types/react-dom@19.3.0",
    ]);
    const audit = yield* runNpm(directory, ["audit", "--omit=dev", "--audit-level=high"]);
    console.log(audit.stdout.trim());
    yield* fs.writeFileString(
      join(directory, "app.tsx"),
      `import React from 'react';import {createClient,toOperationClient,type ShowInput} from '@podstead/sdk';import {TaskView,type OperationClient} from '@podstead/ui';import '@podstead/ui/style.css';const sdk=createClient({url:'http://localhost:8787'});const client:OperationClient=toOperationClient(sdk);export const app=<TaskView view='show-setup' slug='consumer-show' client={client}/>;const show:ShowInput={title:'x',description:'',author:'',email:'',language:'en',categories:[{category:'Technology'}],copyrightNotice:{mode:'automatic',holder:''},explicit:false,type:'episodic',cover:null,feedLimit:200,publicPages:false,locked:true,website:null};export {show};`,
    );
    yield* exec(
      process.execPath,
      [
        join(root, "node_modules/typescript/bin/tsc"),
        "--noEmit",
        "--strict",
        "--skipLibCheck",
        "--moduleResolution",
        "bundler",
        "--module",
        "esnext",
        "--target",
        "es2022",
        "--jsx",
        "react-jsx",
        "app.tsx",
      ],
      { cwd: directory, maxBuffer: 1024 * 1024 },
    );

    const bundle = yield* Effect.tryPromise(() =>
      build({
        absWorkingDir: directory,
        entryPoints: ["app.tsx"],
        bundle: true,
        write: false,
        outdir: "out",
        platform: "browser",
        metafile: true,
        logLevel: "silent",
      }),
    );

    if (Object.keys(bundle.metafile.inputs).some((path) => path.includes(root))) {
      throw new Error("Consumer resolved monorepo source.");
    }

    yield* exec(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "import {createClient} from '@podstead/sdk';import {Effect} from 'effect';const c=createClient({url:'http://localhost:8787',fetch:async()=>Response.json({value:{items:[],next:null}})});const r=await Effect.runPromise(c.call('list_podcasts',{}));if(r.items.length!==0)process.exit(1);",
      ],
      { cwd: directory },
    );
    const cli = join(directory, "node_modules/@podstead/cli/dist/main.js");
    const installerBin = join(directory, "node_modules/@podstead/installer/dist/main.js");

    yield* exec(process.execPath, [cli, "--help"], { cwd: directory });
    yield* exec(process.execPath, [installerBin, "--help"], { cwd: directory });
    yield* Effect.tryPromise(() => verifyStdio(cli, directory));
    yield* Effect.tryPromise(() => verifyBackup(cli, directory));
    const workspace = join(directory, "workspace");

    const workspaceRun = (...args) =>
      exec(process.execPath, [cli, "workspace", ...args], {
        cwd: directory,
        maxBuffer: 4 * 1024 * 1024,
      });

    yield* workspaceRun("init", workspace, "--local", "--skip-install");
    yield* workspaceRun("init", workspace).pipe(Effect.flip);
    yield* fs.readFileString(join(workspace, ".gitignore"));
    const entry = join(workspace, "src/main.tsx");
    const starter = yield* fs.readFileString(entry);
    const broken = starter + '\nexport const unsupported = <div style={{color: "red"}} />;\n';
    yield* fs.writeFileString(entry, broken);
    yield* workspaceRun("install", workspace).pipe(Effect.flip);
    assert.equal(
      JSON.parse(yield* fs.readFileString(join(workspace, "podstead.workspace.json"))).status,
      "install-failed",
    );
    assert.equal(yield* fs.readFileString(entry), broken);
    yield* fs.writeFileString(entry, starter);
    yield* workspaceRun("install", workspace);
    assert.equal(
      JSON.parse(yield* fs.readFileString(join(workspace, "podstead.workspace.json"))).status,
      "ready",
    );
    assert.equal(yield* fs.readFileString(entry), starter);
    yield* runNpm(workspace, ["run", "build"]);
    yield* fs.readFileString(
      join(workspace, "node_modules/@podstead/ui/dist/guidance/ui-design.md"),
    );
    yield* runNpm(workspace, ["exec", "--offline", "--", "podstead", "--version"]);
    const workspaceAudit = yield* runNpm(workspace, ["audit", "--audit-level=high"]);
    console.log(workspaceAudit.stdout.trim());
    const migrationXml = yield* fs.readFileString("test/fixtures/migration.xml");

    const migrationDocument = JSON.stringify({
      url: "https://old.example.com/feed.xml",
      xml: migrationXml,
    });

    const snapshot = createHash("sha256").update(migrationDocument).digest("hex");
    yield* fs.writeFileString(join(directory, `podstead-feed-${snapshot}.json`), migrationDocument);
    yield* fs.writeFileString(join(directory, "migration.json"), JSON.stringify({ snapshot }));

    const inspection = yield* exec(
      process.execPath,
      [
        cli,
        "migration",
        "inspect",
        "--file",
        "migration.json",
        "--upload-root",
        directory,
        "--profile",
        join(directory, "connection.json"),
      ],
      { cwd: directory },
    );

    if (JSON.parse(inspection.stdout).episodes[0].source.guid !== "0001") {
      throw new Error("Packed migration parser failed to preserve source identity.");
    }

    yield* fs.readFileString(
      join(directory, "node_modules/@podstead/cli/dist/skills/podstead-migrate/SKILL.md"),
    );
    yield* verifyInstallerArtifacts(directory, cli, installerBin);
    yield* verifyLocalServer(directory, cli, installerBin);

    console.log(
      "Packed CLI/SDK/UI/installer passed outside-repository runtime, TypeScript, browser bundle, installer validation and resource checks.",
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
