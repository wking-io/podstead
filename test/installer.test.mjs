import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, cp, readFile, writeFile, rm, symlink, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";

async function fixture(task) {
  const root = await mkdtemp(join(tmpdir(), "podstead-installer-"));

  try {
    for (const path of [
      "scripts",
      "packages/installer/src",
      "packages/sdk/dist",
      "infra",
      "alchemy.run.ts",
      "package.json",
    ]) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await cp(path, join(root, path), { recursive: true });
    }

    await symlink(join(process.cwd(), "node_modules"), join(root, "node_modules"), "dir");
    await task(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const run = (root, file, args = [], environment = {}) => {
  const value = spawnSync(process.execPath, [join(root, "scripts", file), ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...environment },
  });

  return { code: value.status, output: value.stdout + value.stderr };
};

const config = {
  name: "podstead",
  stage: "production",
  controlHost: "studio.example.com",
  mediaHost: "media.example.com",
  teamDomain: "team.cloudflareaccess.com",
  ownerEmail: "owner@example.com",
  publicBucket: "podstead-public",
  privateBucket: "podstead-private",
  createEmailIdentityProvider: true,
};

const save = (root, value = config) =>
  writeFile(join(root, "installation.local.json"), JSON.stringify(value));

await test("installation accepts the declared Node lines and rejects unsupported runtimes before planning", () =>
  fixture(async (root) => {
    await save(root);
    const runtime = join(root, "runtime.mjs");

    for (const version of ["24.21.9", "25.8.0", "26.11.9", "27.0.0"]) {
      await writeFile(
        runtime,
        `Object.defineProperty(process.versions, "node", { value: ${JSON.stringify(version)} });`,
      );

      const result = run(root, "install-alchemy.mjs", ["--validate"], {
        NODE_OPTIONS: `--import ${runtime}`,
      });

      assert.notEqual(result.code, 0, version);
      assert.match(result.output, /Installation requires Node.js 24.22/);
    }

    for (const version of ["24.22.0", "24.23.0", "26.12.0"]) {
      await writeFile(
        runtime,
        `Object.defineProperty(process.versions, "node", { value: ${JSON.stringify(version)} });`,
      );

      const result = run(root, "install-alchemy.mjs", ["--validate"], {
        NODE_OPTIONS: `--import ${runtime}`,
      });

      assert.equal(result.code, 0, result.output);
      assert.match(result.output, /validated: true/);
      assert.match(result.output, /livePlan: false/);
    }
  }));

await test("local development uses loopback authentication without generating credentials", () =>
  fixture(async (root) => {
    const result = run(root, "setup.mjs", ["--local"]);
    assert.equal(result.code, 0, result.output);
    await assert.rejects(readFile(join(root, ".dev.vars")));
  }));

await test("setup and deploy validate the same Alchemy configuration without remote changes", () =>
  fixture(async (root) => {
    await save(root);

    for (const file of ["setup.mjs", "deploy.mjs"]) {
      const result = run(root, file, ["--validate"]);
      assert.equal(result.code, 0, result.output);
      assert.match(result.output, /livePlan: false/);
    }
  }));

await test("production installation refuses absent or unsafe configuration", () =>
  fixture(async (root) => {
    assert.equal(run(root, "deploy.mjs", ["--validate"]).code, 1);
    await save(root, { ...config, controlHost: config.mediaHost });
    const result = run(root, "deploy.mjs", ["--validate"]);
    assert.equal(result.code, 1);
    assert.match(result.output, /distinct/);
  }));

await test("GitHub feedback configuration accepts a repository and rejects retired intake settings", () =>
  fixture(async (root) => {
    await save(root, {
      ...config,
      feedbackMode: "automatic",
      feedbackRepository: "example/ui-feedback",
    });
    const valid = run(root, "deploy.mjs", ["--validate"]);
    assert.equal(valid.code, 0, valid.output);

    for (const fields of [
      { feedbackReceiver: false },
      { feedbackUrl: "https://example.com/reports" },
      { feedbackMode: "automatic" },
      { feedbackRepository: "owner/.." },
      { feedbackRepository: "https://github.com/owner/repo" },
    ]) {
      await save(root, { ...config, ...fields });
      assert.equal(run(root, "deploy.mjs", ["--validate"]).code, 1);
    }
  }));

await test("sign-in requires an identity provider and rejects unknown configuration", () =>
  fixture(async (root) => {
    await save(root, { ...config, createEmailIdentityProvider: false });
    assert.equal(run(root, "setup.mjs", ["--validate"]).code, 1);
    await save(root, {
      ...config,
      createEmailIdentityProvider: false,
      identityProviderIds: ["provider-id"],
    });
    assert.equal(run(root, "setup.mjs", ["--validate"]).code, 0);
    await save(root, { ...config, unknown: true });
    assert.equal(run(root, "setup.mjs", ["--validate"]).code, 1);
  }));

await test("an existing apply lock prevents even a concurrent live plan", () =>
  fixture(async (root) => {
    await save(root);
    await mkdir(join(root, ".podstead"));
    await writeFile(join(root, ".podstead/install.lock"), "12345\n");
    const result = run(root, "deploy.mjs", ["--plan"]);
    assert.equal(result.code, 1);
    assert.match(result.output, /Another installation/);
    assert.equal(await readFile(join(root, ".podstead/install.lock"), "utf8"), "12345\n");
  }));

await test("installation supports local and remote cloudflare state backends and rejects unknown backends", () =>
  fixture(async (root) => {
    await save(root, { ...config, state: { backend: "local" } });
    assert.equal(run(root, "deploy.mjs", ["--validate"]).code, 0);

    await save(root, {
      ...config,
      state: { backend: "cloudflare", workerName: "podstead-state", domain: "state.example.com" },
    });
    const remote = run(root, "deploy.mjs", ["--validate"]);
    assert.equal(remote.code, 0, remote.output);

    await save(root, { ...config, state: { backend: "s3" } });
    assert.equal(run(root, "deploy.mjs", ["--validate"]).code, 1);
  }));

await test("metadata backup is consistent, exports Directory metadata, includes release history, and does not print or save credentials", () =>
  fixture(async (root) => {
    const missingUrl = run(root, "backup.mjs");
    assert.equal(missingUrl.code, 2);
    assert.match(missingUrl.output, /Usage:/);

    const secret = "test-credential-not-for-logs";
    const credential = join(root, "credential.local.json");
    await writeFile(credential, JSON.stringify({ token: secret }));
    const mock = join(root, "mock.mjs");
    await writeFile(
      mock,
      `globalThis.fetch=async(url,options)=>{if(new Headers(options.headers).get("Authorization")!==${JSON.stringify("Bearer " + secret)})throw new Error('Credential missing');const s=String(url);if(s.endsWith('list_podcasts'))return Response.json({value:{items:[{slug:'test-show',createdAt:'2026-01-01T00:00:00Z'}],next:null}});if(s.endsWith('list_collaborators'))return Response.json({value:[{id:'collab-1',email:'editor@example.com',shows:['test-show'],capabilities:['drafts:write'],expiresAt:null,revokedAt:null}]});if(s.endsWith('list_grants'))return Response.json({value:[{id:'grant-1',principal:'agent-grant-1',shows:['test-show'],capabilities:['podcasts:read'],expiresAt:null,revokedAt:null}]});return Response.json({value:{version:'consistent',next:null,records:[{table:'podcast_revisions',values:{document:'history'}}]}});};`,
    );

    const result = run(root, "backup.mjs", ["http://localhost:8787"], {
      PODSTEAD_MCP_TOKEN_FILE: credential,
      NODE_OPTIONS: `--import ${mock}`,
    });

    assert.equal(result.code, 0, result.output);
    assert.equal(result.output.includes(secret), false);
    const { readdir } = await import("node:fs/promises");
    const [folder] = await readdir(join(root, "backups"));
    const output = await readFile(join(root, "backups", folder, "test-show.ndjson"), "utf8");
    assert.match(output, /history/);
    assert.equal(output.includes(secret), false);

    const directoryBackup = JSON.parse(
      await readFile(join(root, "backups", folder, "directory.json"), "utf8"),
    );

    assert.equal(directoryBackup.format, 1);
    assert.equal(directoryBackup.shows.length, 1);
    assert.equal(directoryBackup.shows[0].slug, "test-show");
    assert.equal(directoryBackup.collaborators[0].email, "editor@example.com");
    assert.equal(directoryBackup.grants[0].id, "grant-1");
    assert.equal(JSON.stringify(directoryBackup).includes(secret), false);
  }));
