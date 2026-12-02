import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, cp, readFile, writeFile, stat, rm, symlink, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";

async function fixture(task) {
  const root = await mkdtemp(join(tmpdir(), "r2cast-installer-"));

  try {
    for (const path of [
      "scripts",
      "packages/cli/src",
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
  name: "r2cast",
  stage: "production",
  studioHost: "studio.example.com",
  mediaHost: "media.example.com",
  teamDomain: "team.cloudflareaccess.com",
  ownerEmail: "owner@example.com",
  publicBucket: "r2cast-public",
  privateBucket: "r2cast-private",
  adopt: false,
  createEmailIdentityProvider: false,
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

const legacy = {
  name: "r2cast",
  vars: {
    PUBLIC_BASE_URL: "https://media.example.com",
    ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com",
  },
  routes: [{ pattern: "studio.example.com", custom_domain: true }],
  r2_buckets: [
    { binding: "PUBLIC", bucket_name: "r2cast-public" },
    { binding: "PRIVATE", bucket_name: "r2cast-private" },
  ],
  durable_objects: {
    bindings: [
      { name: "DIRECTORY", class_name: "Directory" },
      { name: "PODCASTS", class_name: "Podcast" },
    ],
  },
  migrations: [{ tag: "v1", new_sqlite_classes: ["Directory", "Podcast"] }],
};

await test("local setup writes private credentials, preserves existing credentials and never prints them", () =>
  fixture(async (root) => {
    await writeFile(join(root, ".dev.vars"), "ADMIN_TOKEN=existing-admin\n");
    const first = run(root, "setup.mjs", ["--local"]);
    assert.equal(first.code, 0, first.output);
    const vars = await readFile(join(root, ".dev.vars"), "utf8");
    assert.match(vars, /ADMIN_TOKEN=existing-admin/);
    const key = JSON.parse(await readFile(join(root, "mcp-dev-key.local.json"), "utf8"));
    assert.equal(first.output.includes(key.MCP_TOKEN), false);
    assert.equal((await stat(join(root, ".dev.vars"))).mode & 0o777, 0o600);
    assert.equal(run(root, "setup.mjs", ["--local"]).code, 0);
    assert.equal(await readFile(join(root, ".dev.vars"), "utf8"), vars);
  }));

await test("setup and deploy validate the same Alchemy configuration without remote changes", () =>
  fixture(async (root) => {
    await save(root);

    for (const file of ["setup.mjs", "deploy.mjs"]) {
      const result = run(root, file, ["--validate"]);
      assert.equal(result.code, 0, result.output);
      assert.match(result.output, /livePlan: false/);
    }

    await assert.rejects(readFile(join(root, "wrangler.production.jsonc")));
  }));

await test("production installation refuses absent or unsafe configuration", () =>
  fixture(async (root) => {
    assert.equal(run(root, "deploy.mjs", ["--validate"]).code, 1);
    await save(root, { ...config, studioHost: config.mediaHost });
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

await test("adoption preserves Worker, bucket, hostname and DO identities and requires Access IDs", () =>
  fixture(async (root) => {
    await writeFile(join(root, "wrangler.production.jsonc"), JSON.stringify(legacy));
    await save(root, { ...config, adopt: true });
    assert.equal(run(root, "setup.mjs", ["--validate"]).code, 1);

    const adopt = {
      ...config,
      adopt: true,
      accessApplicationId: "owner-app",
      protocolApplicationId: "mcp-app",
    };

    await save(root, adopt);
    const valid = run(root, "setup.mjs", ["--validate"]);
    assert.equal(valid.code, 0, valid.output);
    await save(root, { ...adopt, publicBucket: "replacement-public" });
    const changed = run(root, "setup.mjs", ["--validate"]);
    assert.equal(changed.code, 1);
    assert.match(changed.output, /identity/);
    await save(root, adopt);
    await writeFile(
      join(root, "wrangler.production.jsonc"),
      JSON.stringify({ ...legacy, durable_objects: { bindings: [] } }),
    );
    assert.match(run(root, "setup.mjs", ["--validate"]).output, /Cannot safely adopt/);
  }));

await test("an existing apply lock prevents even a concurrent live plan", () =>
  fixture(async (root) => {
    await save(root);
    await mkdir(join(root, ".r2cast"));
    await writeFile(join(root, ".r2cast/install.lock"), "12345\n");
    const result = run(root, "deploy.mjs", ["--plan"]);
    assert.equal(result.code, 1);
    assert.match(result.output, /Another installation/);
    assert.equal(await readFile(join(root, ".r2cast/install.lock"), "utf8"), "12345\n");
  }));

await test("metadata backup is consistent, includes release history, and does not print or save credentials", () =>
  fixture(async (root) => {
    const secret = "test-credential-not-for-logs";
    const credential = join(root, "credential.local.json");
    await writeFile(credential, JSON.stringify({ token: secret }));
    const mock = join(root, "mock.mjs");
    await writeFile(
      mock,
      `globalThis.fetch=async(url,options)=>{if(new Headers(options.headers).get("Authorization")!==${JSON.stringify("Bearer " + secret)})throw new Error('Credential missing');return Response.json({value:String(url).endsWith('list_podcasts')?{items:[{slug:'test-show',createdAt:'2026-01-01T00:00:00Z'}],next:null}:{version:'consistent',next:null,records:[{table:'podcast_revisions',values:{document:'history'}}]}});};`,
    );

    const result = run(root, "backup.mjs", ["http://localhost:8787"], {
      R2CAST_MCP_TOKEN_FILE: credential,
      NODE_OPTIONS: `--import ${mock}`,
    });

    assert.equal(result.code, 0, result.output);
    assert.equal(result.output.includes(secret), false);
    const { readdir } = await import("node:fs/promises");
    const [folder] = await readdir(join(root, "backups"));
    const output = await readFile(join(root, "backups", folder, "test-show.ndjson"), "utf8");
    assert.match(output, /history/);
    assert.equal(output.includes(secret), false);
  }));
