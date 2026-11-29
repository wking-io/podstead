import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cloudflareApi } from "../scripts/cloudflare-api.mjs";
import {
  inspectAccount,
  checkConflicts,
  provisionAccess,
  provisionRuntime,
  readJson,
} from "../scripts/install.mjs";

const apiToken = "private-provisioning-token-for-test-only";

function fixtureApi() {
  const records = {
    organization: { auth_domain: "test.cloudflareaccess.com" },
    providers: [{ id: "provider-1", name: "Google", type: "google" }],
    apps: [],
    services: [],
    buckets: [],
    scripts: [],
  };

  const calls = [];
  let lostStudioResponse = false;

  function readResource(path) {
    if (path === "/access/organizations") {
      return records.organization;
    } else if (path === "/access/identity_providers") {
      return records.providers;
    } else if (path === "/access/apps") {
      return records.apps;
    } else if (path === "/access/service_tokens") {
      return records.services;
    } else if (path === "/r2/buckets") {
      return { buckets: records.buckets };
    } else if (path === "/workers/scripts") {
      return records.scripts;
    } else if (path.endsWith("/domains/custom")) {
      return { domains: [] };
    } else if (path.startsWith("/access/apps/")) {
      const app = records.apps.find((a) => a.id === path.split("/")[3]);
      assert.ok(app);

      return path.endsWith("/policies") ? app.policies : app;
    }
  }

  const fetcher = async (input, options) => {
    assert.equal(options.headers.Authorization, `Bearer ${apiToken}`);
    assert.equal(options.redirect, "error");
    const url = new URL(input);
    assert.equal(url.origin, "https://api.cloudflare.com");
    const path = url.pathname.replace(/^\/client\/v4\/accounts\/[^/]+/, "");
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ path, method: options.method, body });
    let result;

    if (options.method === "GET") {
      if (path === "/access/organizations" && !records.organization) {
        return Response.json({ success: false, errors: [] }, { status: 404 });
      }

      result = readResource(path);
    } else if (options.method === "POST") {
      if (path === "/access/organizations") {
        result = records.organization = {
          ...body,
          auth_domain: "generated-team.cloudflareaccess.com",
        };
      } else if (path === "/access/identity_providers") {
        result = { ...body, id: "new-provider" };
        records.providers.push(result);
      } else if (path === "/access/service_tokens") {
        result = {
          ...body,
          id: "service-1",
          client_id: "agent.access",
          client_secret: "one-time-secret",
          enabled: true,
        };
        const { client_secret, ...publicService } = result;
        records.services.push(publicService);
      } else if (path === "/access/apps") {
        result = { ...body, id: `app-${records.apps.length}`, aud: "a".repeat(64) };
        records.apps.push(result);

        if (lostStudioResponse && body.name.endsWith("-studio")) {
          lostStudioResponse = false;
          throw new Error("connection reset after commit");
        }
      }
    }

    assert.notEqual(result, undefined, `${options.method} ${path}`);

    return Response.json({ success: true, result, result_info: { total_pages: 1 } });
  };

  return {
    api: cloudflareApi(apiToken, fetcher),
    records,
    calls,
    loseStudioResponse() {
      lostStudioResponse = true;
    },
  };
}

function state() {
  return {
    version: 2,
    installId: "test-install",
    started: [],
    steps: [],
    plan: {
      name: "podcast-test",
      account: "a".repeat(32),
      zone: "b".repeat(32),
      studio: "studio.example.com",
      media: "podcasts.example.com",
      email: "owner@example.com",
      provider: "provider-1",
    },
  };
}

async function withDirectory(task) {
  const directory = await mkdtemp(join(tmpdir(), "r2cast-install-"));

  try {
    await task(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

await test("installation provisions owner-only Access, isolated agent scopes and private credentials; reruns reconcile", async () =>
  withDirectory(async (directory) => {
    const { api, records, calls } = fixtureApi();
    const saved = state();
    const snapshot = await inspectAccount(api, saved.plan.account);
    checkConflicts(saved, snapshot);
    assert.ok(calls.every((c) => c.method === "GET"));

    const access = await provisionAccess({
      api,
      state: saved,
      snapshot,
      save: async () => {},
      directory,
    });

    assert.deepEqual(access, { team: "test.cloudflareaccess.com", audience: "a".repeat(64) });
    assert.equal(records.apps.length, 3);
    const [studio, mcp, upload] = records.apps;
    assert.equal(studio.domain, "studio.example.com");
    assert.deepEqual(studio.allowed_idps, ["provider-1"]);
    assert.deepEqual(studio.policies[0].include, [{ email: { email: "owner@example.com" } }]);
    assert.equal(studio.policies[0].decision, "allow");
    assert.deepEqual(
      [mcp.domain, upload.domain],
      ["studio.example.com/mcp", "studio.example.com/api/agent/*"],
    );

    for (const app of [mcp, upload]) {
      assert.equal(app.policies[0].decision, "non_identity");
      assert.deepEqual(app.policies[0].include, [{ service_token: { token_id: "service-1" } }]);
    }

    const secret = await readJson(join(directory, "access-agent.local.json"));
    assert.equal(secret.CF_ACCESS_CLIENT_SECRET, "one-time-secret");
    assert.equal((await stat(join(directory, "access-agent.local.json"))).mode & 0o777, 0o600);
    assert.equal(JSON.stringify(saved).includes("one-time-secret"), false);
    assert.equal(JSON.stringify(saved).includes(apiToken), false);
    const writes = calls.filter((c) => c.method === "POST").length;
    records.apps[0].destinations = [{ type: "public", uri: "https://studio.example.com" }];
    await provisionAccess({
      api,
      state: saved,
      snapshot: await inspectAccount(api, saved.plan.account),
      save: async () => {},
      directory,
    });
    assert.equal(calls.filter((c) => c.method === "POST").length, writes);
  }));

await test("a response lost after application creation is reconciled without duplicate applications or token rotation", async () =>
  withDirectory(async (directory) => {
    const fixture = fixtureApi();
    const saved = state();
    fixture.loseStudioResponse();
    await assert.rejects(
      provisionAccess({
        api: fixture.api,
        state: saved,
        snapshot: await inspectAccount(fixture.api, saved.plan.account),
        save: async () => {},
        directory,
      }),
      /no write is retried/,
    );
    assert.equal(fixture.records.apps.length, 1);
    assert.equal((await readJson(join(directory, "access-agent.local.json"))).id, "service-1");
    await provisionAccess({
      api: fixture.api,
      state: saved,
      snapshot: await inspectAccount(fixture.api, saved.plan.account),
      save: async () => {},
      directory,
    });
    assert.equal(fixture.records.apps.length, 3);
    assert.equal(fixture.records.services.length, 1);
  }));

await test("existing Access policies are never silently replaced and missing service secrets stop recovery", async () =>
  withDirectory(async (directory) => {
    const { api, records, calls } = fixtureApi();
    const saved = state();

    const run = async () =>
      provisionAccess({
        api,
        state: saved,
        snapshot: await inspectAccount(api, saved.plan.account),
        save: async () => {},
        directory,
      });

    await run();
    const writes = calls.filter((c) => c.method === "POST").length;
    records.apps[0].policies[0].include = [{ everyone: {} }];
    await assert.rejects(run(), /differ from the saved installation plan/);
    assert.equal(calls.filter((c) => c.method === "POST").length, writes);
    await rm(join(directory, "access-agent.local.json"));
    await assert.rejects(run(), /private credential file is missing/);
    assert.equal(calls.filter((c) => c.method === "POST").length, writes);
  }));

await test("new accounts get an organization and email login, while existing organizations are not modified", async () =>
  withDirectory(async (directory) => {
    const { api, records, calls } = fixtureApi();
    const saved = state();
    records.organization = null;
    records.providers = [];
    saved.plan.provider = "new-otp";

    const result = await provisionAccess({
      api,
      state: saved,
      snapshot: await inspectAccount(api, saved.plan.account),
      save: async () => {},
      directory,
    });

    assert.equal(result.team, "generated-team.cloudflareaccess.com");
    assert.equal(records.providers[0].type, "onetimepin");
    assert.ok(calls.every((c) => !["PUT", "PATCH", "DELETE"].includes(c.method)));
  }));

await test("conflicting hosts, wildcard Access policies, buckets and Workers block automatic adoption", () => {
  const saved = state();
  const empty = { apps: [], buckets: [], scripts: [] };

  for (const domain of [
    "studio.example.com",
    "studio.example.com/api/*",
    "podcasts.example.com/shows/*",
    "*.example.com",
    "*.example.com/admin/*",
  ]) {
    assert.throws(
      () => checkConflicts(saved, { ...empty, apps: [{ domain, name: "Someone else's app" }] }),
      /overlaps/,
    );
  }

  assert.throws(
    () =>
      checkConflicts(saved, {
        ...empty,
        apps: [{ destinations: [{ type: "public", uri: "https://podcasts.example.com/shows" }] }],
      }),
    /overlaps/,
  );
  assert.throws(
    () => checkConflicts(saved, { ...empty, buckets: [{ name: "podcast-test-public" }] }),
    /already exists/,
  );
  assert.throws(
    () => checkConflicts(saved, { ...empty, scripts: [{ id: "podcast-test" }] }),
    /already exists/,
  );
});

await test("management API errors cannot echo tokens, provider messages, or response bodies", async () => {
  const api = cloudflareApi(apiToken, async () =>
    Response.json({ success: false, errors: [{ code: 9109, message: apiToken }] }, { status: 403 }),
  );

  await assert.rejects(
    api.get("/accounts"),
    (error) =>
      error.status === 403 && !error.message.includes(apiToken) && error.message.includes("9109"),
  );

  const network = cloudflareApi(apiToken, async () => {
    throw new Error(apiToken);
  });

  await assert.rejects(
    network.post("/accounts/test/access/apps", {}),
    (error) => !error.message.includes(apiToken),
  );
});

await test("runtime provisioning records progress, uses stdin for secrets and emits a ready MCP configuration", async () =>
  withDirectory(async (directory) => {
    const previous = process.cwd();
    process.chdir(directory);

    try {
      const { api } = fixtureApi();
      const saved = state();

      const config = {
        r2_buckets: [
          { binding: "PUBLIC", bucket_name: "podcast-test-public" },
          { binding: "PRIVATE", bucket_name: "podcast-test-private" },
        ],
      };

      const commands = [];
      const persisted = [];

      const run = () =>
        provisionRuntime({
          state: saved,
          snapshot: { buckets: [] },
          config,
          api,
          save: async () => {
            persisted.push(structuredClone(saved));
          },
          wrangler: async (args, options) => {
            commands.push({ args, options });
          },
        });

      await run();
      assert.ok(persisted.some((s) => s.started.includes("deploy") && !s.steps.includes("deploy")));
      const secret = await readJson("mcp-key.local.json");
      const secretCall = commands.find((c) => c.args[0] === "secret");
      assert.equal(JSON.parse(secretCall.options.input).MCP_TOKEN, secret.MCP_TOKEN);
      assert.equal(JSON.stringify(commands.map((c) => c.args)).includes(secret.MCP_TOKEN), false);
      const mcp = await readJson("mcp-config.local.json");
      assert.equal(mcp.mcpServers.r2cast.env.R2CAST_URL, "https://studio.example.com");
      assert.ok(
        mcp.mcpServers.r2cast.env.R2CAST_ACCESS_TOKEN_FILE.endsWith("access-agent.local.json"),
      );
      const count = commands.length;
      await run();
      assert.equal(commands.length, count);
      await rm("mcp-key.local.json");
      await assert.rejects(run(), /Restore mcp-key.local.json/);
      assert.equal(commands.length, count);
    } finally {
      process.chdir(previous);
    }
  }));
