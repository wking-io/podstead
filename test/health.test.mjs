import { Effect } from "effect";
import { test } from "node:test";
import assert from "node:assert/strict";
import { tsImport } from "tsx/esm/api";

const { verifyInstallationHealth } = await tsImport(
  "../packages/installer/src/health.ts",
  import.meta.url,
);

const origin = "https://studio.example.com";

await test("deployment health waits through DNS and domain activation, then verifies owner protection", async () => {
  let discovery = 0;
  let waits = 0;
  await Effect.runPromise(
    verifyInstallationHealth(origin, {
      attempts: 3,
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
        fetch: async () => Response.json({ resource: "https://other.example/mcp" }),
      }),
    ),
    /without the expected resource/,
  );
});
