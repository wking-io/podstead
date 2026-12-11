import { test } from "node:test";
import assert from "node:assert/strict";
import { access, mkdtemp, cp, readFile, writeFile, rm, symlink, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { tsImport } from "tsx/esm/api";
import { Effect } from "effect";
import { NodeServices } from "@effect/platform-node";

async function fixture(task) {
  const root = await mkdtemp(join(tmpdir(), "podstead-installer-"));

  try {
    for (const path of [
      "scripts",
      "packages/installer/src",
      "packages/sdk/dist",
      "packages/cli/dist",
      "infra",
      "alchemy.run.ts",
      "package.json",
    ]) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await cp(path, join(root, path), { recursive: true });
    }

    for (const path of ["node_modules", "packages/installer/node_modules"]) {
      await symlink(join(process.cwd(), path), join(root, path), "dir");
    }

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

const accepts = async (value) => {
  const { readInstallation } = await tsImport("../infra/config.ts", import.meta.url);
  const directory = await mkdtemp(join(tmpdir(), "podstead-config-"));
  const file = join(directory, "installation.local.json");

  try {
    await writeFile(file, JSON.stringify(value));

    return await Effect.runPromise(
      readInstallation(file).pipe(
        Effect.provide(NodeServices.layer),
        Effect.match({ onSuccess: () => true, onFailure: () => false }),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

await test("installation accepts the declared Node lines and rejects unsupported runtimes before planning", () =>
  fixture(async (root) => {
    await save(root);
    const runtime = join(root, "runtime.mjs");

    for (const version of ["24.21.9", "26.11.9"]) {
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

    for (const version of ["24.22.0"]) {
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

    for (const file of ["setup.mjs", "install-alchemy.mjs"]) {
      const result = run(root, file, ["--validate"]);
      assert.equal(result.code, 0, result.output);
      assert.match(result.output, /livePlan: false/);
    }
  }));

await test("production installation refuses absent or unsafe configuration", () =>
  fixture(async (root) => {
    assert.equal(run(root, "install-alchemy.mjs", ["--validate"]).code, 1);
    await save(root, { ...config, controlHost: config.mediaHost });
    const result = run(root, "install-alchemy.mjs", ["--validate"]);
    assert.equal(result.code, 1);
    assert.match(result.output, /controlHost and mediaHost must be distinct/);
    assert.match(result.output, /#choosing-your-hostnames/);

    await save(root, { ...config, mediaHost: `https://${config.mediaHost}` });
    const invalidHost = run(root, "install-alchemy.mjs", ["--validate"]);
    assert.equal(invalidHost.code, 1);
    assert.match(invalidHost.output, /#choosing-your-hostnames/);
  }));

await test("agent feedback configuration accepts on or off and rejects retired GitHub settings", () =>
  fixture(async (root) => {
    for (const fields of [
      { feedbackMode: "on" },
      { feedbackMode: "off" },
      { feedbackMode: "on", feedbackIntakeUrl: "https://intake.example.com/v1/reports" },
    ]) {
      await save(root, { ...config, ...fields });
      const valid = run(root, "install-alchemy.mjs", ["--validate"]);
      assert.equal(valid.code, 0, valid.output);
    }

    for (const fields of [
      { feedbackReceiver: false },
      { feedbackUrl: "https://example.com/reports" },
      { feedbackMode: "automatic" },
      { feedbackMode: "review" },
      { feedbackRepository: "example/ui-feedback" },
      { feedbackIntakeUrl: "http://intake.example.com" },
    ]) {
      await save(root, { ...config, ...fields });
      assert.equal(run(root, "install-alchemy.mjs", ["--validate"]).code, 1);
    }
  }));

await test("agentMode accepts review or agent and still reads the old agentPublishing key", async () => {
  assert.equal(await accepts({ ...config, agentMode: "review" }), true);
  assert.equal(await accepts({ ...config, agentMode: "agent" }), true);
  assert.equal(await accepts({ ...config, agentPublishing: "review" }), true);
  assert.equal(await accepts({ ...config, agentMode: "review", agentPublishing: "review" }), true);
  assert.equal(await accepts({ ...config, agentMode: "agent", agentPublishing: "review" }), false);
  assert.equal(await accepts({ ...config, agentMode: "automatic" }), false);
});

await test("sign-in requires an identity provider and rejects unknown configuration", async () => {
  assert.equal(
    await accepts({ ...config, createEmailIdentityProvider: false, cloudflareSignIn: false }),
    false,
  );
  assert.equal(await accepts({ ...config, createEmailIdentityProvider: false }), true);
  assert.equal(await accepts({ ...config, sessionDuration: "720h" }), true);
  assert.equal(await accepts({ ...config, sessionDuration: "a month" }), false);
  assert.equal(
    await accepts({
      ...config,
      createEmailIdentityProvider: false,
      identityProviderIds: ["provider-id"],
    }),
    true,
  );
  assert.equal(await accepts({ ...config, unknown: true }), false);
});

await test("an existing apply lock prevents even a concurrent live plan", () =>
  fixture(async (root) => {
    await save(root);
    await mkdir(join(root, ".podstead"));
    await writeFile(join(root, ".podstead/install.lock"), "12345\n");
    const result = run(root, "install-alchemy.mjs", ["--plan"]);
    assert.equal(result.code, 1);
    assert.match(result.output, /Another installation/);
    assert.equal(await readFile(join(root, ".podstead/install.lock"), "utf8"), "12345\n");
  }));

await test("a live plan stops at a hostname conflict before Alchemy starts", () =>
  fixture(async (root) => {
    await save(root);
    const requests = join(root, "requests.log");

    const result = run(root, "install-alchemy.mjs", ["--plan", "--no-input"], {
      NODE_OPTIONS: `--import ${join(process.cwd(), "test/fixtures/cloudflare-api.mjs")}`,
      CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
      CLOUDFLARE_API_TOKEN: "test-token",
      PODSTEAD_TEST_REQUESTS: requests,
      PODSTEAD_TEST_CLOUDFLARE: JSON.stringify({
        zones: [{ id: "a1b2c3d4e5f60718293a4b5c6d7e8f90", name: "example.com" }],
        records: [],
        buckets: { wking: [config.mediaHost] },
        workerDomains: [],
        routes: [],
      }),
    });

    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /R2 bucket "wking" uses it as a custom domain/);
    assert.match((await readFile(requests, "utf8")).trim(), /^(GET [^\n]+\n?)+$/);
    await assert.rejects(access(join(root, ".alchemy")));
    await assert.rejects(access(join(root, ".podstead/install.lock")));
  }));

await test("a live plan stops before Alchemy when no sign-in method exists", () =>
  fixture(async (root) => {
    await save(root, { ...config, createEmailIdentityProvider: false });

    const result = run(root, "install-alchemy.mjs", ["--plan", "--no-input"], {
      NODE_OPTIONS: `--import ${join(process.cwd(), "test/fixtures/cloudflare-api.mjs")}`,
      CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
      CLOUDFLARE_API_TOKEN: "test-token",
      PODSTEAD_TEST_REQUESTS: join(root, "requests.log"),
      PODSTEAD_TEST_CLOUDFLARE: JSON.stringify({
        zones: [{ id: "a1b2c3d4e5f60718293a4b5c6d7e8f90", name: "example.com" }],
        records: [],
        buckets: {},
        workerDomains: [],
        routes: [],
        identityProviders: [{ id: "pin", name: "PIN", type: "onetimepin" }],
      }),
    });

    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /No sign-in method is available/);
    await assert.rejects(access(join(root, ".alchemy")));
  }));

await test("installation supports local and remote cloudflare state backends and rejects unknown backends", async () => {
  assert.equal(await accepts({ ...config, state: { backend: "local" } }), true);
  assert.equal(
    await accepts({
      ...config,
      state: { backend: "cloudflare", workerName: "podstead-state", domain: "state.example.com" },
    }),
    true,
  );
  assert.equal(await accepts({ ...config, state: { backend: "s3" } }), false);
});

await test("cloudflare state uses an installation-specific Worker unless workerName is set", async () => {
  const { cloudflareStateOptions } = await tsImport("../infra/config.ts", import.meta.url);

  assert.deepEqual(cloudflareStateOptions("studio", { backend: "cloudflare" }), {
    workerName: "studio-state",
  });
  assert.deepEqual(
    cloudflareStateOptions("studio", { backend: "cloudflare", workerName: "podstead-state" }),
    { workerName: "podstead-state" },
  );
});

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

await test("metadata backup --out writes directly to requested directory and refuses to overwrite", () =>
  fixture(async (root) => {
    const mock = join(root, "mock.mjs");
    await writeFile(
      mock,
      `globalThis.fetch=async(url)=>{const s=String(url);if(s.endsWith('list_podcasts'))return Response.json({value:{items:[{slug:'out-show',createdAt:'2026-01-01T00:00:00Z'}],next:null}});if(s.endsWith('list_collaborators')||s.endsWith('list_grants'))return Response.json({value:[]});return Response.json({value:{version:'v1',next:null,records:[{table:'config',values:{id:1,document:'{}'}}]}});};`,
    );

    const outA = join(root, "custom-out");

    const first = run(root, "backup.mjs", ["http://localhost:8787", "--out", outA], {
      PODSTEAD_MCP_TOKEN_FILE: "",
      NODE_OPTIONS: `--import ${mock}`,
    });

    assert.equal(first.code, 0, first.output);
    assert.match(await readFile(join(outA, "out-show.ndjson"), "utf8"), /out-show/);
    assert.match(await readFile(join(outA, "directory.json"), "utf8"), /out-show/);

    const overwriteDirectory = run(root, "backup.mjs", ["http://localhost:8787", `--out=${outA}`], {
      PODSTEAD_MCP_TOKEN_FILE: "",
      NODE_OPTIONS: `--import ${mock}`,
    });

    assert.equal(overwriteDirectory.code, 1);
    assert.match(overwriteDirectory.output, /Refusing to overwrite existing backup file/);

    const outB = join(root, "custom-out-equals");

    const second = run(root, "backup.mjs", ["http://localhost:8787", `--out=${outB}`], {
      PODSTEAD_MCP_TOKEN_FILE: "",
      NODE_OPTIONS: `--import ${mock}`,
    });

    assert.equal(second.code, 0, second.output);
    assert.match(await readFile(join(outB, "out-show.ndjson"), "utf8"), /out-show/);

    const outC = join(root, "existing-show-only");
    await mkdir(outC, { recursive: true });
    await writeFile(join(outC, "out-show.ndjson"), "existing\n");

    const overwriteShow = run(root, "backup.mjs", ["http://localhost:8787", "--out", outC], {
      PODSTEAD_MCP_TOKEN_FILE: "",
      NODE_OPTIONS: `--import ${mock}`,
    });

    assert.equal(overwriteShow.code, 1);
    assert.match(overwriteShow.output, /Refusing to overwrite existing backup file/);
    assert.equal(await readFile(join(outC, "out-show.ndjson"), "utf8"), "existing\n");
  }));

await test("restore script supports --dry-run, --show, full restore with collaborators, and fails non-zero on errors", () =>
  fixture(async (root) => {
    const missingArgs = run(root, "restore.mjs");
    assert.equal(missingArgs.code, 2);
    assert.match(missingArgs.output, /Usage:/);

    const backupDir = join(root, "saved-backup");
    await mkdir(backupDir, { recursive: true });
    await writeFile(
      join(backupDir, "alpha.ndjson"),
      `${JSON.stringify({ format: 3, slug: "alpha" })}\n`,
    );
    await writeFile(
      join(backupDir, "beta.ndjson"),
      `${JSON.stringify({ format: 3, slug: "beta" })}\n`,
    );
    await writeFile(
      join(backupDir, "directory.json"),
      JSON.stringify({
        format: 1,
        exportedAt: "2026-01-02T00:00:00Z",
        shows: [
          { slug: "alpha", createdAt: "2026-01-01T00:00:00Z" },
          { slug: "beta", createdAt: "2026-01-01T00:00:00Z" },
        ],
        collaborators: [
          {
            id: "collab-active",
            email: "editor@example.com",
            shows: ["alpha"],
            capabilities: ["podcasts:read", "drafts:write"],
            expiresAt: null,
            revokedAt: null,
          },
          {
            id: "collab-revoked",
            email: "revoked@example.com",
            shows: ["alpha"],
            capabilities: ["podcasts:read"],
            expiresAt: null,
            revokedAt: "2026-01-01T12:00:00Z",
          },
        ],
        grants: [],
      }),
    );

    const logFile = join(root, "calls.ndjson");
    const mock = join(root, "mock-restore.mjs");
    await writeFile(
      mock,
      `import { appendFileSync } from "node:fs";globalThis.fetch=async(url,options)=>{const op=String(url).split("/").pop();const body=JSON.parse(options.body);appendFileSync(${JSON.stringify(logFile)},JSON.stringify({op,body})+"\\n");if(op==="restore_podcast"){if(body.slug==="beta"&&process.env.FAIL_BETA==="1"){return Response.json({error:{code:"Conflict",message:"Target podcast is not empty.",retryable:false}},{status:409});}return Response.json({value:{slug:body.slug,dryRun:Boolean(body.dryRun),counts:{config:1,episodes:2,podcast_revisions:3,released_manifest:1,releases:1,command_receipts:1,audit_records:1,public_assets:1,distribution:0},verifiedAssets:["media/"+body.slug+"/cover.png"],...(body.dryRun?{wouldRegenerateFeed:true,wouldRegeneratePage:false}:{feedRegenerated:true,pageRegenerated:false})}});}if(op==="add_collaborator"){return Response.json({value:{id:"new-id",email:body.email,shows:body.shows,capabilities:body.capabilities,expiresAt:body.expiresAt,revokedAt:null}});}throw new Error("Unexpected op: "+op);};`,
    );

    const dry = run(
      root,
      "restore.mjs",
      ["http://localhost:8787", backupDir, "--dry-run", "--show", "alpha"],
      {
        PODSTEAD_MCP_TOKEN_FILE: "",
        NODE_OPTIONS: `--import ${mock}`,
      },
    );

    assert.equal(dry.code, 0, dry.output);
    assert.match(dry.output, /\[dry-run\] alpha:/);
    assert.match(dry.output, /Would re-register collaborator editor@example\.com/);
    assert.match(dry.output, /sign in again/);

    const dryCalls = (await readFile(logFile, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));

    assert.equal(dryCalls.length, 1);
    assert.equal(dryCalls[0].op, "restore_podcast");
    assert.equal(dryCalls[0].body.slug, "alpha");
    assert.equal(dryCalls[0].body.dryRun, true);
    assert.equal(dryCalls[0].body.createdAt, "2026-01-01T00:00:00Z");

    await writeFile(logFile, "");

    const live = run(root, "restore.mjs", ["http://localhost:8787", backupDir], {
      PODSTEAD_MCP_TOKEN_FILE: "",
      NODE_OPTIONS: `--import ${mock}`,
    });

    assert.equal(live.code, 0, live.output);
    assert.match(live.output, /Restored alpha:/);
    assert.match(live.output, /Restored beta:/);
    assert.match(live.output, /Re-registered collaborator editor@example\.com/);

    const liveCalls = (await readFile(logFile, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));

    assert.deepEqual(
      liveCalls.map((c) => `${c.op}:${c.body.slug ?? c.body.email}`),
      ["restore_podcast:alpha", "restore_podcast:beta", "add_collaborator:editor@example.com"],
    );

    const failed = run(root, "restore.mjs", ["http://localhost:8787", backupDir], {
      PODSTEAD_MCP_TOKEN_FILE: "",
      FAIL_BETA: "1",
      NODE_OPTIONS: `--import ${mock}`,
    });

    assert.equal(failed.code, 1);
    assert.match(failed.output, /Failed to restore "beta"/);

    await rm(join(backupDir, "beta.ndjson"));
    await writeFile(logFile, "");

    for (const flags of [[], ["--dry-run"]]) {
      const incomplete = run(root, "restore.mjs", ["http://localhost:8787", backupDir, ...flags], {
        PODSTEAD_MCP_TOKEN_FILE: "",
        NODE_OPTIONS: `--import ${mock}`,
      });

      assert.notEqual(incomplete.code, 0);
      assert.match(
        incomplete.output,
        /Missing show backup listed in directory.json: .*beta.ndjson/,
      );
      assert.equal(await readFile(logFile, "utf8"), "");
    }
  }));
