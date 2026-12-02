import { NodeServices } from "@effect/platform-node";
import { Effect, Scope, Exit, Schema } from "effect";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm, mkdir, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { request as httpRequest } from "node:http";
import { startPreview } from "../packages/cli/src/preview.ts";
import { transitionWorkspace, installWorkspace } from "../packages/cli/src/workspace.ts";

async function availablePort() {
  const server = createServer();
  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
    server.address(),
  );

  const port = address.port;
  await new Promise((resolve) => {
    server.close(resolve);
  });

  return port;
}

await test("workspace recovery cannot skip preparation or validation", () => {
  const state = { format: 1, version: "0.2.0", status: "preparing" };
  assert.throws(() => transitionWorkspace(state, "ready"));
  const failed = transitionWorkspace(state, "preparation-failed");
  assert.throws(() => transitionWorkspace(failed, "installing"));
  const prepared = transitionWorkspace(state, "prepared");
  const installing = transitionWorkspace(prepared, "installing");

  const retry = transitionWorkspace(
    transitionWorkspace(installing, "install-failed"),
    "installing",
  );

  assert.equal(transitionWorkspace(retry, "ready").status, "ready");
  assert.equal(transitionWorkspace(installing, "installing").status, "installing");
  assert.throws(() => transitionWorkspace(transitionWorkspace(retry, "ready"), "prepared"));
});

await test("workspace installation respects an existing lock and preserves authored files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "podstead-workspace-lock-"));

  try {
    await mkdir(join(directory, ".podstead"));
    await writeFile(join(directory, ".podstead/install.lock"), "other process");
    await writeFile(join(directory, "authored.txt"), "keep this");
    await assert.rejects(
      Effect.runPromise(
        installWorkspace(directory).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      ),
      /Cannot acquire/,
    );
    assert.equal(
      await readFile(join(directory, ".podstead/install.lock"), "utf8"),
      "other process",
    );
    assert.equal(await readFile(join(directory, "authored.txt"), "utf8"), "keep this");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test("local preview forwards validated operations while retaining credentials on the server", async () => {
  const directory = await mkdtemp(join(tmpdir(), "podstead-preview-"));
  const secret = "preview-credential-not-for-browser";
  const profile = join(directory, "connection.json");
  const requests = [];
  await writeFile(join(directory, "index.html"), '<div id="root">Task preview</div>');
  await writeFile(profile, JSON.stringify({ token: secret }));
  await writeFile(join(directory, ".env.local"), `VITE_SECRET=${secret}`);
  await writeFile(join(directory, "env.js"), "export default import.meta.env;");
  await symlink(profile, join(directory, "alias.json"));

  const scope = await Effect.runPromise(Scope.make());

  const { origin } = await Effect.runPromise(
    startPreview({
      directory,
      privateFiles: [profile],
      port: await availablePort(),
      connection: {
        url: "https://studio.example.com",
        headers: { Authorization: `Bearer ${secret}` },
        fetch: async (url, options) => {
          requests.push({ url, options });

          if (Schema.decodeUnknownSync(Schema.String)(url).endsWith("get_podcast")) {
            return Response.json(
              {
                error: {
                  code: "Forbidden",
                  message: "This grant cannot access that show.",
                  retryable: false,
                },
              },
              { status: 403 },
            );
          }

          return Response.json({ value: { items: [], next: null } });
        },
      },
    }).pipe(Effect.provideService(Scope.Scope, scope), Effect.provide(NodeServices.layer)),
  );

  const headers = { Origin: origin, "Content-Type": "application/json" };

  try {
    const response = await fetch(`${origin}/api/v1/list_podcasts`, {
      method: "POST",
      headers,
      body: "{}",
    });

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { value: { items: [], next: null } });
    assert.equal(requests[0].url, "https://studio.example.com/api/v1/list_podcasts");
    assert.equal(new Headers(requests[0].options.headers).get("Authorization"), `Bearer ${secret}`);
    assert.equal(requests[0].options.redirect, "error");

    const denied = await fetch(`${origin}/api/v1/get_podcast`, {
      method: "POST",
      headers,
      body: JSON.stringify({ slug: "other-show" }),
    });

    assert.deepEqual((await denied.json()).error, {
      code: "Forbidden",
      message: "This grant cannot access that show.",
      retryable: false,
    });

    for (const path of ["/", "/env.js"]) {
      const result = await fetch(`${origin}${path}`);
      assert.equal(result.status, 200, path);
      assert.equal((await result.text()).includes(secret), false, path);
    }

    for (const path of [
      "/connection.json",
      "/connection.json?raw",
      "/alias.json?raw",
      "/.env.local",
      `/@fs/${profile.replaceAll("\\", "/")}?raw`,
    ]) {
      const result = await fetch(`${origin}${path}`);
      assert.ok(result.status >= 400, path);
      assert.equal((await result.text()).includes(secret), false, path);
    }

    const before = requests.length;

    for (const request of [
      { method: "GET", headers },
      { method: "POST", headers: { ...headers, Origin: "https://attacker.example" }, body: "{}" },
      { method: "POST", headers: { ...headers, "sec-fetch-site": "cross-site" }, body: "{}" },
      { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      { method: "POST", headers: { ...headers, "Content-Type": "text/plain" }, body: "{}" },
      { method: "POST", headers, body: "not JSON" },
      { method: "POST", headers, body: JSON.stringify({ unexpected: true }) },
      { method: "POST", headers, body: JSON.stringify({ text: "x".repeat(1024 * 1024) }) },
    ]) {
      const result = await fetch(`${origin}/api/v1/list_podcasts`, request);
      assert.ok(result.status >= 400, JSON.stringify(request).slice(0, 200));
    }

    assert.equal(
      (await fetch(`${origin}/api/v1/unknown`, { method: "POST", headers, body: "{}" })).status,
      400,
    );

    const invalidHost = await new Promise((resolve, reject) => {
      const request = httpRequest(
        `${origin}/api/v1/list_podcasts`,
        { method: "POST", headers: { ...headers, Host: "attacker.example" } },
        (response) => {
          response.resume();
          response.on("end", () => resolve(response.statusCode));
        },
      );

      request.on("error", reject);
      request.end("{}");
    });

    assert.equal(invalidHost, 403);
    assert.equal(requests.length, before);
  } finally {
    await Effect.runPromise(Scope.close(scope, Exit.void));
    await rm(directory, { recursive: true, force: true });
  }
});
