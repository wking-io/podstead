import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { createServer, get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Effect, Fiber, Scope, Exit } from "effect";
import { NodeServices } from "@effect/platform-node";
import { createClient } from "../packages/sdk/src/index.ts";
import { storeAsset } from "../packages/cli/src/public-download.ts";
import { installWorkspace } from "../packages/cli/src/workspace.ts";
import { runNpm } from "../packages/cli/src/npm.ts";
import { startPreview } from "../packages/cli/src/preview.ts";

const run = (effect) => Effect.runPromise(effect.pipe(Effect.provide(NodeServices.layer)));

async function eventually(check) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await check()) {
      return;
    }

    await delay(25);
  }

  assert.fail("Expected completion within five seconds.");
}

await test(
  "SDK cancellation aborts a response after headers while its body is pending",
  { timeout: 10_000 },
  async () => {
    let signal;
    let reading = false;

    const client = createClient({
      url: "https://studio.example.com",
      fetch: (_url, options) => {
        signal = options.signal;

        const stream = new ReadableStream({
          start(controller) {
            signal.addEventListener("abort", () => controller.error(new Error("aborted")), {
              once: true,
            });
          },
        });

        const response = new Response(stream, { headers: { "Content-Type": "application/json" } });
        const json = response.json.bind(response);
        response.json = () => {
          reading = true;

          return json();
        };

        return Promise.resolve(response);
      },
    });

    const fiber = Effect.runFork(client.call("list_podcasts", {}));
    await eventually(() => reading);
    await Effect.runPromise(Fiber.interrupt(fiber));
    assert.equal(signal.aborted, true);
  },
);

await test(
  "interrupting a streamed download closes HTTP and removes incomplete private files",
  { timeout: 10_000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), "podstead-interrupted-download-"));
    let disconnected = false;

    const server = createServer((_request, response) => {
      response.on("close", () => {
        disconnected = true;
      });
      response.writeHead(200, { "Content-Type": "audio/mpeg" });
      response.write("ID3");
    });

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();

    const response = await new Promise((resolve, reject) => {
      const request = get(`http://127.0.0.1:${address.port}/audio`, resolve);
      request.once("error", reject);
    });

    const fiber = Effect.runFork(
      storeAsset(root, response, "interrupted", {
        expectedBytes: 100,
        expectedType: "audio/mpeg",
      }).pipe(Effect.provide(NodeServices.layer)),
    );

    try {
      await eventually(async () => (await readdir(root)).length === 1);
      await Effect.runPromise(Fiber.interrupt(fiber));
      await eventually(() => disconnected);
      assert.deepEqual(await readdir(root), []);
    } finally {
      await Effect.runPromise(Fiber.interrupt(fiber));
      server.closeAllConnections();
      await new Promise((resolve) => {
        server.close(resolve);
      });
      await rm(root, { recursive: true, force: true });
    }
  },
);

await test(
  "workspace interruption stops npm descendants before releasing its lock and retains retry state",
  { timeout: 30_000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), "podstead-interrupted-workspace-"));
    const packages = join(root, ".podstead/packages");
    const source = join(root, "fixture");
    await mkdir(packages, { recursive: true });
    await mkdir(source);
    const dependencies = {};

    for (const name of ["cli", "sdk", "ui"]) {
      await writeFile(
        join(source, "package.json"),
        JSON.stringify({ name: `@podstead/${name}`, version: "0.1.0" }),
      );
      await run(runNpm(source, ["pack", "--ignore-scripts", "--pack-destination", packages]));
      dependencies[`@podstead/${name}`] = `file:.podstead/packages/podstead-${name}-0.1.0.tgz`;
    }

    await writeFile(
      join(root, "package.json"),
      JSON.stringify({
        private: true,
        dependencies,
        scripts: { preinstall: "node hold.mjs", check: "node -e process.exit(0)" },
      }),
    );
    await writeFile(
      join(root, "podstead.workspace.json"),
      JSON.stringify({ format: 1, version: "0.1.0", source: "local", status: "prepared" }),
    );
    await writeFile(join(root, "authored.txt"), "keep this");
    await writeFile(
      join(root, "hold.mjs"),
      `import {spawn} from 'node:child_process';import {writeFileSync} from 'node:fs';const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'});writeFileSync('processes.json',JSON.stringify([process.pid,child.pid]));setInterval(()=>{},1000);`,
    );
    const fiber = Effect.runFork(installWorkspace(root).pipe(Effect.provide(NodeServices.layer)));

    try {
      await eventually(async () => (await readdir(root)).includes("processes.json"));
      const pids = JSON.parse(await readFile(join(root, "processes.json"), "utf8"));
      await Effect.runPromise(Fiber.interrupt(fiber));
      assert.equal(
        JSON.parse(await readFile(join(root, "podstead.workspace.json"), "utf8")).status,
        "install-failed",
      );
      assert.equal((await readdir(join(root, ".podstead"))).includes("install.lock"), false);
      assert.equal(await readFile(join(root, "authored.txt"), "utf8"), "keep this");

      for (const pid of pids) {
        await eventually(() => {
          try {
            process.kill(pid, 0);

            return false;
          } catch (error) {
            return error.code === "ESRCH";
          }
        });
      }
    } finally {
      await Effect.runPromise(Fiber.interrupt(fiber));
      await rm(root, { recursive: true, force: true });
    }
  },
);

await test(
  "closing a preview scope interrupts active operations and releases its port",
  { timeout: 10_000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), "podstead-preview-scope-"));
    await writeFile(join(root, "index.html"), "Preview");
    const reservation = createServer();
    await new Promise((resolve) => {
      reservation.listen(0, "127.0.0.1", resolve);
    });
    const port = reservation.address().port;
    await new Promise((resolve) => {
      reservation.close(resolve);
    });
    const scope = await Effect.runPromise(Scope.make());
    let signal;

    const preview = await run(
      startPreview({
        directory: root,
        privateFiles: [],
        port,
        connection: {
          url: "https://studio.example.com",
          fetch: (_url, options) => {
            signal = options.signal;

            return new Promise((_resolve, reject) => {
              signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
            });
          },
        },
      }).pipe(Effect.provideService(Scope.Scope, scope)),
    );

    const request = fetch(`${preview.origin}/api/v1/list_podcasts`, {
      method: "POST",
      headers: { Origin: preview.origin, "Content-Type": "application/json" },
      body: "{}",
    }).then(
      () => undefined,
      () => undefined,
    );

    try {
      await eventually(() => !!signal);
      await Effect.runPromise(Scope.close(scope, Exit.void));
      assert.equal(signal.aborted, true);
      await request;
      await new Promise((resolve) => {
        reservation.listen(port, "127.0.0.1", resolve);
      });
      await new Promise((resolve) => {
        reservation.close(resolve);
      });
    } finally {
      await Effect.runPromise(Scope.close(scope, Exit.void));
      await rm(root, { recursive: true, force: true });
    }
  },
);
