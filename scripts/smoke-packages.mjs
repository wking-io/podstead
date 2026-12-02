import { mkdtemp, writeFile, cp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { build } from "esbuild";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const exec = promisify(execFile);

const root = process.cwd();

const directory = await mkdtemp(join(tmpdir(), "podstead consumer-"));

try {
  const tarballs = [];

  for (const name of ["sdk", "ui", "cli"]) {
    const { stdout } = await exec("npm", ["pack", "--json", "--pack-destination", directory], {
      cwd: resolve("packages", name),
    });

    const packed = JSON.parse(stdout)[0];

    for (const required of ["README.md", "LICENSE"]) {
      if (!packed.files.some((file) => file.path === required)) {
        throw new Error(`${name} package is missing ${required}.`);
      }
    }

    tarballs.push(join(directory, packed.filename));
  }

  await writeFile(
    join(directory, "package.json"),
    JSON.stringify({ type: "module", private: true }),
  );
  await exec(
    "npm",
    [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      ...tarballs,
      "@types/react@19.3.3",
      "@types/react-dom@19.3.0",
    ],
    { cwd: directory, maxBuffer: 1024 * 1024 },
  );

  const audit = await exec("npm", ["audit", "--omit=dev", "--audit-level=high"], {
    cwd: directory,
    maxBuffer: 1024 * 1024,
  });

  console.log(audit.stdout.trim());
  await writeFile(
    join(directory, "app.tsx"),
    `import React from 'react';import {Effect} from 'effect';import {createClient,type ShowInput} from '@podstead/sdk';import {TaskView,type OperationClient} from '@podstead/ui';import '@podstead/ui/style.css';const sdk=createClient({url:'http://localhost:8787'});const client:OperationClient={call:(name,input)=>Effect.runPromise(sdk.call(name,input))};export const app=<TaskView view='show-setup' slug='consumer-show' client={client}/>;const show:ShowInput={title:'x',description:'',author:'',email:'',language:'en',category:'Technology',explicit:false,type:'episodic',cover:null,feedLimit:200,publicPages:false,website:null};export {show};`,
  );
  await exec(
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

  const bundle = await build({
    absWorkingDir: directory,
    entryPoints: ["app.tsx"],
    bundle: true,
    write: false,
    outdir: "out",
    platform: "browser",
    metafile: true,
    logLevel: "silent",
  });

  if (Object.keys(bundle.metafile.inputs).some((path) => path.includes(root))) {
    throw new Error("Consumer resolved monorepo source.");
  }

  await exec(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "import {createClient} from '@podstead/sdk';import {Effect} from 'effect';const c=createClient({url:'http://localhost:8787',fetch:async()=>Response.json({value:{items:[],next:null}})});const r=await Effect.runPromise(c.call('list_podcasts',{}));if(r.items.length!==0)process.exit(1);",
    ],
    { cwd: directory },
  );
  const cli = join(directory, "node_modules/@podstead/cli/dist/main.js");
  await exec(process.execPath, [cli, "--help"], { cwd: directory });
  const workspace = join(directory, "workspace");

  const workspaceRun = (...args) =>
    exec(process.execPath, [cli, "workspace", ...args], {
      cwd: directory,
      maxBuffer: 4 * 1024 * 1024,
    });

  await workspaceRun("init", workspace, "--skip-install");
  await assert.rejects(workspaceRun("init", workspace));
  await readFile(join(workspace, ".gitignore"), "utf8");
  const entry = join(workspace, "src/main.tsx");
  const starter = await readFile(entry, "utf8");
  const broken = starter + '\nexport const unsupported = <div style={{color: "red"}} />;\n';
  await writeFile(entry, broken);
  await assert.rejects(workspaceRun("install", workspace));
  assert.equal(
    JSON.parse(await readFile(join(workspace, "podstead.workspace.json"), "utf8")).status,
    "install-failed",
  );
  assert.equal(await readFile(entry, "utf8"), broken);
  await writeFile(entry, starter);
  await workspaceRun("install", workspace);
  assert.equal(
    JSON.parse(await readFile(join(workspace, "podstead.workspace.json"), "utf8")).status,
    "ready",
  );
  assert.equal(await readFile(entry, "utf8"), starter);
  await exec("npm", ["run", "build"], { cwd: workspace, maxBuffer: 4 * 1024 * 1024 });
  await readFile(join(workspace, "node_modules/@podstead/ui/dist/guidance/ui-design.md"), "utf8");
  await exec(join(workspace, "node_modules/.bin/podstead"), ["--version"], { cwd: workspace });
  const workspaceAudit = await exec("npm", ["audit", "--audit-level=high"], { cwd: workspace });
  console.log(workspaceAudit.stdout.trim());
  const migrationXml = await readFile("test/fixtures/migration.xml", "utf8");

  const migrationDocument = JSON.stringify({
    url: "https://old.example.com/feed.xml",
    xml: migrationXml,
  });

  const snapshot = createHash("sha256").update(migrationDocument).digest("hex");
  await writeFile(join(directory, `podstead-feed-${snapshot}.json`), migrationDocument);
  await writeFile(join(directory, "migration.json"), JSON.stringify({ snapshot }));

  const inspection = await exec(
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

  await readFile(
    join(directory, "node_modules/@podstead/cli/dist/skills/podstead-migrate/SKILL.md"),
    "utf8",
  );
  await cp("infra/installation.example.json", join(directory, "installation.json"));
  await exec(process.execPath, [cli, "install", "--validate", "--file", "installation.json"], {
    cwd: directory,
  });
  await exec(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "const stack=await import('./node_modules/@podstead/cli/dist/deployment/alchemy.run.mjs');if(!stack.default)throw new Error('Missing stack');",
    ],
    {
      cwd: directory,
      env: { ...process.env, PODSTEAD_INSTALLATION: join(directory, "installation.json") },
    },
  );

  const assets = await readFile(
    join(directory, "node_modules/@podstead/cli/dist/deployment/public/task/inline.html"),
    "utf8",
  );

  if (!assets.includes('<script type="module">')) {
    throw new Error("Missing inline task artifact");
  }

  const shipped = await readdir(
    join(directory, "node_modules/@podstead/cli/dist/deployment/public"),
  );

  if (["index.html", "app.js", "style.css"].some((file) => shipped.includes(file))) {
    throw new Error("Deployment must not include the permanent compatibility studio.");
  }

  console.log(
    "Packed CLI/SDK/UI passed outside-repository runtime, TypeScript, browser bundle, installer validation and resource checks.",
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}
