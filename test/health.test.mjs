import { Effect } from "effect";
import { test } from "node:test";
import assert from "node:assert/strict";
import { tsImport } from "tsx/esm/api";

const { verifyInstallationHealth } = await tsImport(
  "../packages/installer/src/health.ts",
  import.meta.url,
);

const origin = "https://studio.example.com";

const resolved = () => Effect.succeed("resolved");

await test("deployment health waits through DNS and domain activation, then verifies owner protection", async () => {
  let discovery = 0;
  let waits = 0;
  await Effect.runPromise(
    verifyInstallationHealth(origin, {
      attempts: 3,
      resolve: resolved,
      wait: () =>
        Effect.sync(() => {
          waits++;
        }),
      fetch: async (url, options) => {
        assert.equal(options.redirect, "manual");

        if (url.endsWith("/api/v1/list_grants")) {
          return new Response(null, { status: 302 });
        }

        discovery++;

        if (discovery === 1) {
          throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
        }

        if (discovery === 2) {
          return new Response("Activating", { status: 503 });
        }

        return Response.json({ resource: `${origin}/mcp` });
      },
    }),
  );
  assert.equal(waits, 2);
});

await test("deployment health reports retained resources when DNS never resolves", async () => {
  await assert.rejects(
    Effect.runPromise(
      verifyInstallationHealth(origin, {
        attempts: 2,
        resolve: () => Effect.succeed("unknown"),
        wait: () => Effect.void,
        fetch: async () => {
          throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
        },
      }),
    ),
    /hostname is not resolving.*Resources and state were retained/,
  );
});

await test("deployment health never accepts an unprotected owner route or incorrect discovery", async () => {
  await assert.rejects(
    Effect.runPromise(
      verifyInstallationHealth(origin, {
        resolve: resolved,
        fetch: async (url) =>
          url.endsWith("/api/v1/list_grants")
            ? Response.json({ items: [] })
            : Response.json({ resource: `${origin}/mcp` }),
        wait: () =>
          Effect.sync(() => {
            assert.fail("Unprotected owner route must fail immediately");
          }),
      }),
    ),
    /owner authentication health check failed/,
  );
  await assert.rejects(
    Effect.runPromise(
      verifyInstallationHealth(origin, {
        attempts: 1,
        resolve: resolved,
        fetch: async () => Response.json({ resource: "https://other.example/mcp" }),
      }),
    ),
    /without the expected resource/,
  );
});

await test("deployment health waits for public DNS before touching the hostname", async () => {
  const answers = ["missing", "missing", "resolved"];
  const asked = [];
  let fetched = 0;
  await Effect.runPromise(
    verifyInstallationHealth(origin, {
      wait: () => Effect.void,
      resolve: (host) =>
        Effect.sync(() => {
          asked.push(host);
          assert.equal(fetched, 0, "No request may reach the hostname before it resolves");

          return answers.shift();
        }),
      fetch: async (url) => {
        fetched++;

        return url.endsWith("/api/v1/list_grants")
          ? new Response(null, { status: 302 })
          : Response.json({ resource: `${origin}/mcp` });
      },
    }),
  );
  assert.deepEqual(asked, ["studio.example.com", "studio.example.com", "studio.example.com"]);
});

await test("deployment health stops before the hostname when public DNS never resolves", async () => {
  await assert.rejects(
    Effect.runPromise(
      verifyInstallationHealth(origin, {
        dnsAttempts: 2,
        wait: () => Effect.void,
        resolve: () => Effect.succeed("missing"),
        fetch: async () => assert.fail("The hostname must not be requested"),
      }),
    ),
    /does not resolve on public DNS.*Do not open or share the MCP link/,
  );
});

await test("deployment health names a stale local DNS cache when public DNS already resolves", async () => {
  await assert.rejects(
    Effect.runPromise(
      verifyInstallationHealth(origin, {
        attempts: 1,
        resolve: resolved,
        fetch: async () => {
          throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
        },
      }),
    ),
    /this computer's resolver does not yet/,
  );
});

await test("public DNS lookups use 1.1.1.1 and treat an unreachable resolver as unknown", async () => {
  const { resolvePublicly } = await tsImport(
    "../packages/installer/src/health.ts",
    import.meta.url,
  );

  const urls = [];

  const answer = await Effect.runPromise(
    resolvePublicly("studio.example.com", async (url) => {
      urls.push(url);

      return Response.json(
        url.includes("type=A&") || url.endsWith("type=A")
          ? { Status: 0, Answer: [{ type: 1 }] }
          : { Status: 0 },
      );
    }),
  );

  assert.equal(answer, "resolved");
  assert.ok(
    urls.every((url) => url.startsWith("https://1.1.1.1/dns-query?name=studio.example.com")),
  );
  assert.equal(
    await Effect.runPromise(
      resolvePublicly("studio.example.com", async () => Response.json({ Status: 3 })),
    ),
    "missing",
  );
  assert.equal(
    await Effect.runPromise(
      resolvePublicly("studio.example.com", async () => {
        throw new TypeError("fetch failed");
      }),
    ),
    "unknown",
  );
});

await test("media health waits through the 1014 activation window until the bare host answers 404", async () => {
  const { verifyMediaHealth } = await tsImport(
    "../packages/installer/src/health.ts",
    import.meta.url,
  );

  const statuses = [403, 403, 404];
  let waits = 0;

  const health = await Effect.runPromise(
    verifyMediaHealth("https://podcasts.example.com", {
      resolve: resolved,
      wait: () =>
        Effect.sync(() => {
          waits++;
        }),
      fetch: async (url, options) => {
        assert.equal(url, "https://podcasts.example.com/");
        assert.equal(options.method, "HEAD");

        return new Response(null, { status: statuses.shift() });
      },
    }),
  );

  assert.equal(health, "ready");
  assert.equal(waits, 2);

  const pending = await Effect.runPromise(
    verifyMediaHealth("https://podcasts.example.com", {
      attempts: 2,
      resolve: resolved,
      wait: () => Effect.void,
      fetch: async () => new Response("error code: 1014", { status: 403 }),
    }),
  );

  assert.equal(pending, "activating");
});
