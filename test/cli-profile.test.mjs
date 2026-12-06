import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, realpath, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const cli = resolve("packages/cli/dist/main.js");

const installer = "packages/installer/dist/main.js";

const cleanEnv = {
  ...process.env,
  PODSTEAD_URL: "",
  PODSTEAD_MCP_TOKEN: "",
  PODSTEAD_MCP_TOKEN_FILE: "",
};

const runCli = (args, options = {}) =>
  spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    env: cleanEnv,
    ...options,
  });

const runCliAsync = (args, input) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      env: cleanEnv,
      stdio: ["pipe", "pipe", "pipe"],
    });

    const stdout = [];
    const stderr = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (status) =>
      resolve({
        status,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      }),
    );

    if (input !== undefined) {
      child.stdin.write(input);
    }

    child.stdin.end();
  });

await test("CLI rejects malformed connection and credential files without echoing private values", async () => {
  const directory = await mkdtemp(join(tmpdir(), "podstead-profile-"));

  try {
    const profile = join(directory, "connection.json");
    const token = join(directory, "agent.json");
    const secret = "private-value-never-print";

    const run = (args) => runCli(["podcast", "list", "--profile", profile, ...args]);

    await writeFile(profile, JSON.stringify({ url: [secret] }));
    const invalidProfile = run([]);
    assert.equal(invalidProfile.status, 1);
    assert.match(invalidProfile.stderr, /Invalid connection profile/);
    assert.ok(!invalidProfile.stderr.includes(secret));
    await writeFile(profile, JSON.stringify({ url: "http://localhost:1" }));
    await writeFile(token, JSON.stringify({ token: { secret } }));
    const invalidToken = run(["--token-file", token]);
    assert.equal(invalidToken.status, 1);
    assert.match(invalidToken.stderr, /Invalid agent credential/);
    assert.ok(!invalidToken.stderr.includes(secret));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test("CLI upload reads FILE inside the upload root and names the path it looked for", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "podstead-upload-root-")));
  const root = join(directory, "media");
  await mkdir(join(root, "sub"), { recursive: true });
  await writeFile(join(directory, "here.mp3"), "ID3");

  try {
    const upload = (cwd, file) =>
      runCli(["upload", "my-show", file, "--upload-root", root, "--url", "http://127.0.0.1:1"], {
        cwd,
      });

    const outside = upload(directory, "here.mp3");
    assert.equal(outside.status, 2);
    assert.equal(
      outside.stderr.trim(),
      `File must be inside the upload root (${root}); looked for ${join(root, "here.mp3")}`,
    );

    const inside = upload(join(root, "sub"), "missing.mp3");
    assert.equal(inside.status, 2);
    assert.match(inside.stderr, new RegExp(`looked for ${join(root, "sub", "missing.mp3")}$`, "m"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test("CLI connect resets previously saved auth headers when switching servers", async () => {
  const directory = await mkdtemp(join(tmpdir(), "podstead-connect-"));
  const seenHeaders = [];

  const server = createServer((request, response) => {
    seenHeaders.push(request.headers);
    request.resume();
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify({
        value: {
          version: "0.1.0",
          actor: { id: "owner:local", kind: "owner" },
          operations: [],
          features: {},
          scheduleRevocationPolicy: "accepted",
        },
      }),
    );
  });

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address();
  const profile = join(directory, "connection.json");

  try {
    await writeFile(
      profile,
      JSON.stringify({
        url: "https://prod.example.com",
        headers: { "CF-Access-Token": "prod-access-jwt" },
      }),
    );

    const connected = await runCliAsync([
      "connect",
      `http://127.0.0.1:${port}`,
      "--profile",
      profile,
    ]);

    assert.equal(connected.status, 0, connected.stderr);
    assert.equal(seenHeaders[0]["cf-access-token"], undefined);

    const saved = JSON.parse(await readFile(profile, "utf8"));
    assert.equal(saved.url, `http://127.0.0.1:${port}`);
    assert.equal(saved.headers, undefined);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => {
      server.close(() => resolve());
    });
    await rm(directory, { recursive: true, force: true });
  }
});

await test("CLI access show prints a per-show summary instead of every operation", async () => {
  const directory = await mkdtemp(join(tmpdir(), "podstead-access-"));
  const bodies = [];

  const server = createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      bodies.push({ url: request.url, body: Buffer.concat(chunks).toString("utf8") });
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          value: {
            version: "0.1.0",
            actor: { id: "agent-1", kind: "agent" },
            operations: [
              {
                name: "publish_release",
                description: "Publish",
                available: true,
                capability: "releases:publish",
                mutates: true,
              },
            ],
            features: {},
            scheduleRevocationPolicy: "accepted",
            publishing: {
              mode: "agent",
              shows: [
                {
                  slug: "my-show",
                  publish: true,
                  schedule: true,
                  cancel: true,
                  withdraw: true,
                  explanation: "You can publish releases for my-show.",
                },
              ],
            },
          },
        }),
      );
    });
  });

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address();
  const profile = join(directory, "connection.json");

  try {
    await writeFile(profile, JSON.stringify({ url: `http://127.0.0.1:${port}` }));

    const shown = await runCliAsync(["access", "--show", "my-show", "--profile", profile]);
    assert.equal(shown.status, 0, shown.stderr);

    const summary = JSON.parse(shown.stdout);
    assert.deepEqual(Object.keys(summary).sort(), ["actor", "canChangeOwnAccess", "mode", "shows"]);
    assert.equal(summary.mode, "agent");
    assert.equal(summary.canChangeOwnAccess, true);
    assert.equal(summary.shows[0].slug, "my-show");
    assert.match(bodies[0].url, /capabilities$/);
    assert.deepEqual(JSON.parse(bodies[0].body), { slug: "my-show" });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => {
      server.close(() => resolve());
    });
    await rm(directory, { recursive: true, force: true });
  }
});

await test("ordinary CLI calls scope saved headers to the profile origin", async () => {
  const directory = await mkdtemp(join(tmpdir(), "podstead-profile-origin-"));

  try {
    const profile = join(directory, "profile.json");
    const mock = join(directory, "fetch.mjs");
    await writeFile(
      profile,
      JSON.stringify({ url: "https://studio.example", headers: { "X-Profile-Test": "saved" } }),
    );
    await writeFile(
      mock,
      `import assert from "node:assert/strict";
      globalThis.fetch = async (_, { headers }) => {
        assert.equal(headers.get("X-Profile-Test"), process.env.EXPECT_SAVED || null);
        assert.equal(headers.get("authorization"),process.env.EXPECT_BEARER || null);
        return Response.json({value:{items:[],next:null}});
      };`,
    );

    const run = (options, environment) =>
      runCli(["podcast", "list", "--profile", profile, ...options], {
        env: { ...cleanEnv, NODE_OPTIONS: `--import ${mock}`, ...environment },
      });

    for (const [options, environment] of [
      [["--url", "https://STUDIO.example:443/"], { EXPECT_SAVED: "saved" }],
      [["--url", "https://studio.example:8443"], {}],
      [[], { PODSTEAD_URL: "http://localhost:8787" }],
      [
        [],
        {
          PODSTEAD_URL: "https://new.example",
          PODSTEAD_MCP_TOKEN: "test-token",
          EXPECT_BEARER: "Bearer test-token",
        },
      ],
    ]) {
      const result = run(options, environment);
      assert.equal(result.status, 0, result.stderr);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test("CLI supports -h, -v, plain-text and JSON help, subcommand help, validation errors, and stdin input", async () => {
  const help = runCli(["-h"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: podstead/);
  assert.match(help.stdout, /release prepare\|publish\|schedule\|cancel\|retry\|get\|list/);
  assert.match(help.stdout, /^ {2}access \[show\|full\|set\|mode review\|agent\]/m);

  const jsonHelp = runCli(["--help", "--json"]);
  assert.equal(jsonHelp.status, 0);
  const parsedHelp = JSON.parse(jsonHelp.stdout);
  assert.ok(Array.isArray(parsedHelp.commands));

  const subHelp = runCli(["podcast", "--help"]);
  assert.equal(subHelp.status, 0);
  assert.match(subHelp.stdout, /^Usage: podstead podcast/);
  assert.match(subHelp.stdout, /--slug SLUG[^\n]*\(create\)/);

  const actionHelp = runCli(["podcast", "update", "--help"]);
  assert.equal(actionHelp.status, 0);
  assert.match(actionHelp.stdout, /^Usage: podstead podcast update SHOW/);
  assert.match(actionHelp.stdout, /--key KEY/);

  const version = runCli(["-v"]);
  assert.equal(version.status, 0);
  assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);

  const missingUploadFile = runCli(["upload", "my-show"]);
  assert.equal(missingUploadFile.status, 2);
  assert.match(missingUploadFile.stderr, /Supply a file path/);

  const mcpWithoutStdio = runCli(["mcp"]);
  assert.equal(mcpWithoutStdio.status, 2);
  assert.match(mcpWithoutStdio.stderr, /--stdio/);

  const unknownLongFlag = runCli(["podcast", "list", "--limt", "10"]);
  assert.equal(unknownLongFlag.status, 2);
  assert.match(unknownLongFlag.stderr, /Unknown flag --limt/);

  const valuelessFile = runCli(["call", "list_podcasts", "--file"]);
  assert.equal(valuelessFile.status, 2);
  assert.match(valuelessFile.stderr, /--file requires a value/);

  const installerUnknown = spawnSync(process.execPath, [installer, "--valdiate"], {
    encoding: "utf8",
    env: cleanEnv,
  });

  assert.equal(installerUnknown.status, 2);
  assert.match(installerUnknown.stderr, /Unknown flag --valdiate/);

  const installerMissingFile = spawnSync(process.execPath, [installer, "--file", "--validate"], {
    encoding: "utf8",
    env: cleanEnv,
  });

  assert.equal(installerMissingFile.status, 2);
  assert.match(installerMissingFile.stderr, /--file requires a value/);

  for (const command of ["init", "dev"]) {
    const commandHelp = spawnSync(process.execPath, [installer, command, "--help"], {
      encoding: "utf8",
      env: cleanEnv,
    });

    assert.equal(commandHelp.status, 0, commandHelp.stderr);
    assert.match(commandHelp.stdout, new RegExp(`^Usage: podstead-install ${command}`));
  }

  const server = createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ value: { items: [], next: null } }));
    });
  });

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address();

  try {
    const piped = await runCliAsync(
      ["call", "list_podcasts", "--file", "-", "--url", `http://127.0.0.1:${port}`],
      '{"after":""}',
    );

    assert.equal(piped.status, 0, piped.stderr);
    assert.deepEqual(JSON.parse(piped.stdout), { items: [], next: null });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => {
      server.close(() => resolve());
    });
  }
});

const checkStdioParity = async (canUpload, feedbackMode) => {
  const server = createServer((request, response) => {
    request.resume();
    response.writeHead(200, { "Content-Type": "application/json" });

    if (request.url === "/api/v1/feedback_policy") {
      response.end(
        JSON.stringify({
          value: { mode: feedbackMode, delivery: "podstead-intake" },
        }),
      );

      return;
    }

    response.end(
      JSON.stringify({
        value: {
          version: "0.1.0",
          actor: { id: "agent:test", kind: "agent" },
          operations: [
            {
              name: "list_podcasts",
              capability: "podcasts:read",
              mutates: false,
              available: true,
              description: "List accessible podcasts.",
            },
            {
              name: "prepare_upload",
              capability: "assets:upload",
              mutates: true,
              available: canUpload,
              description: "Start or resume a binary upload.",
            },
            {
              name: "send_feedback",
              capability: "podcasts:read",
              mutates: true,
              available: true,
              description: "Report friction.",
            },
          ],
          features: {},
          scheduleRevocationPolicy: "accepted",
        },
      }),
    );
  });

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address();
  const client = new Client({ name: "stdio-parity-test", version: "1" });

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, "mcp", "--stdio"],
    env: {
      ...cleanEnv,
      PODSTEAD_URL: `http://127.0.0.1:${port}`,
    },
    stderr: "pipe",
  });

  try {
    await client.connect(transport);
    const { tools } = await client.listTools();

    return {
      hasUploadFile: tools.some((tool) => tool.name === "upload_file"),
      hasSendFeedback: tools.some((tool) => tool.name === "send_feedback"),
      instructions: client.getInstructions() ?? "",
    };
  } finally {
    await client.close();
    server.closeAllConnections();
    await new Promise((resolve) => {
      server.close(() => resolve());
    });
  }
};

await test("stdio MCP gates upload_file on prepare_upload capability and shows send_feedback only when the owner turned feedback on", async () => {
  const readOnlyOff = await checkStdioParity(false, "off");
  assert.equal(readOnlyOff.hasUploadFile, false);
  assert.equal(readOnlyOff.instructions.includes("send_feedback"), false);
  assert.equal(readOnlyOff.hasSendFeedback, false);
  assert.match(readOnlyOff.instructions, /ask the user to confirm the hostnames/);
  assert.match(readOnlyOff.instructions, /podcasts\.example\.com for public feeds/);
  assert.match(readOnlyOff.instructions, /#choosing-your-hostnames/);

  const uploadOn = await checkStdioParity(true, "on");
  assert.equal(uploadOn.hasUploadFile, true);
  assert.equal(uploadOn.hasSendFeedback, true);
  assert.equal(uploadOn.instructions.includes("send_feedback"), true);
});

const readBody = (request) =>
  new Promise((resolve) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => resolve(new URLSearchParams(body)));
  });

const capabilitiesBody = JSON.stringify({
  value: {
    version: "0.1.0",
    actor: { id: "owner", kind: "owner" },
    operations: [],
    features: {},
    scheduleRevocationPolicy: "accepted",
  },
});

const oauthStudio = () => {
  const calls = { tokens: [], bearers: [], revoked: [] };
  let issued = 0;

  const handle = async (request, response) => {
    if (request.url === "/oauth/register") {
      request.resume();
      response.writeHead(201, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ client_id: "cli-client" }));

      return;
    }

    if (request.url === "/oauth/token") {
      const form = await readBody(request);

      if (form.get("token")) {
        calls.revoked.push(form.get("token"));
        response.writeHead(200);
        response.end();

        return;
      }

      calls.tokens.push(Object.fromEntries(form));
      issued += 1;
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          access_token: `access-${issued}`,
          refresh_token: `refresh-${issued}`,
          expires_in: issued === 1 ? 1 : 3600,
        }),
      );

      return;
    }

    calls.bearers.push(request.headers.authorization);
    request.resume();
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(capabilitiesBody);
  };

  const server = createServer((request, response) => {
    handle(request, response).catch(() => response.destroy());
  });

  return { server, calls };
};

await test("podstead login signs in with OAuth PKCE, refreshes the session and logs out", async () => {
  const directory = await mkdtemp(join(tmpdir(), "podstead-login-"));
  const { server, calls } = oauthStudio();

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const origin = `http://127.0.0.1:${server.address().port}`;
  const profile = join(directory, "connection.json");

  try {
    const child = spawn(
      process.execPath,
      [cli, "login", origin, "--no-browser", "--profile", profile],
      { env: cleanEnv, stdio: ["pipe", "pipe", "pipe"] },
    );

    const closed = new Promise((resolve) => {
      child.on("close", resolve);
    });

    const stdout = [];
    let stderr = "";
    child.stdout.on("data", (chunk) => stdout.push(chunk));

    const link = await new Promise((resolve, reject) => {
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
        const match = /(http:\/\/127\.0\.0\.1:\d+\/authorize\?\S+)/.exec(stderr);

        if (match) {
          resolve(new URL(match[1]));
        }
      });
      child.on("error", reject);
    });

    assert.equal(link.searchParams.get("scope"), "podstead podstead:session offline_access");
    assert.equal(link.searchParams.get("code_challenge_method"), "S256");
    const callback = new URL(link.searchParams.get("redirect_uri"));
    assert.equal(callback.hostname, "127.0.0.1");

    const forged = await fetch(`${callback.href}?code=stolen&state=${"0".repeat(64)}`);
    assert.equal(forged.status, 400);

    assert.notEqual(await closed, 0);
    assert.match(stderr, /cancelled or did not come from this terminal/);

    const retry = spawn(
      process.execPath,
      [cli, "login", origin, "--no-browser", "--profile", profile],
      { env: cleanEnv, stdio: ["pipe", "pipe", "pipe"] },
    );

    const retryClosed = new Promise((resolve) => {
      retry.on("close", resolve);
    });

    let retryErr = "";
    retry.stdout.on("data", (chunk) => stdout.push(chunk));

    const retryLink = await new Promise((resolve) => {
      retry.stderr.on("data", (chunk) => {
        retryErr += chunk;
        const match = /(http:\/\/127\.0\.0\.1:\d+\/authorize\?\S+)/.exec(retryErr);

        if (match && retryErr.includes("Still listening")) {
          resolve(new URL(match[1]));
        }
      });
    });

    const returned = new URL(retryLink.searchParams.get("redirect_uri"));
    returned.searchParams.set("code", "good-code");
    returned.searchParams.set("state", retryLink.searchParams.get("state"));
    assert.match(retryErr, /can't connect/);
    retry.stdin.write("http://127.0.0.1/callback?code=wrong\n");

    await new Promise((resolve) => {
      retry.stderr.on("data", () => {
        if (/does not finish this sign-in/.test(retryErr)) {
          resolve();
        }
      });
    });

    retry.stdin.write(`${returned.href}\n`);

    assert.equal(await retryClosed, 0, retryErr);
    assert.match(Buffer.concat(stdout).toString("utf8"), /"signedIn"/);
    assert.equal(calls.tokens[0].grant_type, "authorization_code");
    assert.equal(calls.tokens[0].code, "good-code");
    assert.ok(calls.tokens[0].code_verifier.length >= 43);
    assert.deepEqual(calls.bearers, ["Bearer access-1"]);

    const saved = JSON.parse(await readFile(profile, "utf8"));
    assert.equal(saved.url, origin);
    assert.equal(saved.headers, undefined);
    assert.equal(saved.session.refresh, "refresh-1");

    const used = await runCliAsync(
      ["call", "capabilities", "--file", "-", "--profile", profile],
      "{}",
    );

    assert.equal(used.status, 0, used.stderr);
    assert.equal(calls.tokens[1].grant_type, "refresh_token");
    assert.equal(calls.tokens[1].refresh_token, "refresh-1");
    assert.equal(calls.bearers.at(-1), "Bearer access-2");
    assert.equal(JSON.parse(await readFile(profile, "utf8")).session.refresh, "refresh-2");

    const loggedOut = await runCliAsync(["logout", "--profile", profile]);
    assert.equal(loggedOut.status, 0, loggedOut.stderr);
    assert.deepEqual(calls.revoked, ["refresh-2"]);
    assert.equal(JSON.parse(await readFile(profile, "utf8")).session, undefined);
  } finally {
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
