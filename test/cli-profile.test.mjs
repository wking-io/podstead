import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

await test("CLI rejects malformed connection and credential files without echoing private values", async () => {
  const directory = await mkdtemp(join(tmpdir(), "podstead-profile-"));

  try {
    const profile = join(directory, "connection.json");
    const token = join(directory, "agent.json");
    const access = join(directory, "access.json");
    const secret = "private-value-never-print";

    const run = (args, env = {}) =>
      spawnSync(
        process.execPath,
        ["packages/cli/dist/main.js", "podcast", "list", "--profile", profile, ...args],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            PODSTEAD_URL: "",
            PODSTEAD_MCP_TOKEN: "",
            PODSTEAD_MCP_TOKEN_FILE: "",
            PODSTEAD_ACCESS_TOKEN_FILE: "",
            ...env,
          },
        },
      );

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
    await writeFile(access, JSON.stringify({ CF_ACCESS_CLIENT_ID: secret }));
    const invalidAccess = run([], { PODSTEAD_ACCESS_TOKEN_FILE: access });
    assert.equal(invalidAccess.status, 1);
    assert.match(invalidAccess.stderr, /Invalid Access credential/);
    assert.ok(!invalidAccess.stderr.includes(secret));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
