import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const cli = "packages/cli/dist/main.js";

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

await test("CLI supports -h, -v, plain-text and JSON help, subcommand help, validation errors, and stdin input", async () => {
  const help = runCli(["-h"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: podstead/);
  assert.match(help.stdout, /release prepare\|publish\|schedule\|cancel\|retry\|get\|list/);

  const jsonHelp = runCli(["--help", "--json"]);
  assert.equal(jsonHelp.status, 0);
  const parsedHelp = JSON.parse(jsonHelp.stdout);
  assert.ok(Array.isArray(parsedHelp.commands));

  const subHelp = runCli(["podcast", "--help"]);
  assert.equal(subHelp.status, 0);
  assert.match(subHelp.stdout, /^Usage: podstead podcast/);

  const version = runCli(["-v"]);
  assert.equal(version.status, 0);
  assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);

  const missingUploadFile = runCli(["upload", "my-show"]);
  assert.equal(missingUploadFile.status, 2);
  assert.match(missingUploadFile.stderr, /Supply a file path/);

  const mcpWithoutStdio = runCli(["mcp"]);
  assert.equal(mcpWithoutStdio.status, 2);
  assert.match(mcpWithoutStdio.stderr, /--stdio/);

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
