import assert from "node:assert/strict";
import { test } from "node:test";
import { tsImport } from "tsx/esm/api";
import { Effect } from "effect";
import { NodeServices } from "@effect/platform-node";
import { accountId, cloudflareApi } from "./fixtures/cloudflare-api.mjs";

process.env.CLOUDFLARE_ACCOUNT_ID = accountId;

process.env.CLOUDFLARE_API_TOKEN = "test-token";

const { CloudflareApi, checkHostnames } = await tsImport(
  "../packages/installer/src/hosts.ts",
  import.meta.url,
);

const config = {
  name: "podstead",
  stage: "production",
  controlHost: "studio.example.com",
  mediaHost: "podcasts.example.com",
  teamDomain: "team.cloudflareaccess.com",
  ownerEmail: "owner@example.com",
  publicBucket: "podstead-public",
  privateBucket: "podstead-private",
  createEmailIdentityProvider: true,
};

const zone = { id: "a1b2c3d4e5f60718293a4b5c6d7e8f90", name: "example.com" };

const world = (overrides) => ({
  zones: [zone],
  records: [{ name: "studio.example.com", type: "TXT", content: "verification" }],
  buckets: { "podstead-private": [], archive: ["files.example.com"] },
  workerDomains: [],
  routes: [],
  ...overrides,
});

const requests = [];

let current = world({});

globalThis.fetch = cloudflareApi(
  () => current,
  (line) => requests.push(line),
);

const check = async (value, confirmations) => {
  current = value;
  requests.length = 0;

  const message = await Effect.runPromise(
    checkHostnames(config, confirmations).pipe(
      Effect.provide(CloudflareApi),
      Effect.provide(NodeServices.layer),
      Effect.match({ onSuccess: () => undefined, onFailure: (error) => error.message }),
    ),
  );

  assert.ok(requests.length > 0);
  assert.deepEqual(
    requests.filter((line) => !line.startsWith("GET ")),
    [],
  );

  return message;
};

await test("free hostnames pass the check with read-only requests", async () => {
  assert.equal(await check(world({})), undefined);
});

await test("an address record on the hostname stops the plan and names the record", async () => {
  const message = await check(
    world({
      records: [{ name: "studio.example.com", type: "CNAME", content: "blog.example.net" }],
    }),
  );

  assert.match(message, /Nothing was created/);
  assert.match(
    message,
    /studio\.example\.com\n {2}- A CNAME DNS record points it to blog\.example\.net\./,
  );
  assert.match(message, /#choosing-your-hostnames/);
});

await test("a custom domain on another R2 bucket is reported once by bucket name", async () => {
  const message = await check(
    world({
      buckets: { "podstead-public": [], wking: ["podcasts.example.com"] },
      records: [
        {
          name: "podcasts.example.com",
          type: "CNAME",
          content: "public.r2.dev",
          meta: { r2_bucket: "wking", read_only: true },
        },
      ],
    }),
  );

  assert.equal(message.match(/R2 bucket "wking" uses it as a custom domain\./g).length, 1);
  assert.doesNotMatch(message, /studio\.example\.com/);
});

await test("another Worker's custom domain or route on the hostname is reported by Worker name", async () => {
  const message = await check(
    world({
      workerDomains: [{ id: "domain-1", hostname: "studio.example.com", service: "blog" }],
      records: [
        {
          name: "studio.example.com",
          type: "AAAA",
          content: "100::",
          meta: { origin_worker_id: "domain-1", read_only: true },
        },
      ],
      routes: [{ id: "route-1", zone: zone.id, pattern: "podcasts.example.com/*", script: "edge" }],
    }),
  );

  assert.match(message, /studio\.example\.com\n {2}- Worker "blog" uses it as a custom domain\.\n/);
  assert.match(
    message,
    /podcasts\.example\.com\n {2}- Worker "edge" has the route podcasts\.example\.com\/\*\./,
  );
});

await test("re-running on this installation's own Worker domain, route and bucket domain passes", async () => {
  const message = await check(
    world({
      buckets: { "podstead-public": ["podcasts.example.com"], "podstead-private": [] },
      workerDomains: [{ id: "domain-1", hostname: "studio.example.com", service: "podstead" }],
      routes: [
        { id: "route-1", zone: zone.id, pattern: "studio.example.com/*", script: "podstead" },
      ],
      records: [
        {
          name: "studio.example.com",
          type: "AAAA",
          content: "100::",
          meta: { origin_worker_id: "domain-1", read_only: true },
        },
        {
          name: "podcasts.example.com",
          type: "CNAME",
          content: "public.r2.dev",
          meta: { r2_bucket: "podstead-public", read_only: true },
        },
      ],
    }),
  );

  assert.equal(message, undefined);
});

await test("a hostname outside the account's domains asks for the domain to be added", async () => {
  const message = await check(world({ zones: [] }));

  assert.match(
    message,
    /studio\.example\.com\n {2}- No domain in this Cloudflare account covers it\. Add the domain to the account first\./,
  );
  assert.match(message, /podcasts\.example\.com\n {2}- No domain/);
});

await test("a custom domain on an EU-jurisdiction bucket is found", async () => {
  const message = await check(
    world({ jurisdictions: { eu: { "eu-archive": ["podcasts.example.com"] } } }),
  );

  assert.match(
    message,
    /podcasts\.example\.com\n {2}- R2 bucket "eu-archive" in the EU jurisdiction uses it as a custom domain\./,
  );
});

await test("a FedRAMP jurisdiction the account cannot use is skipped quietly", async () => {
  for (const deniedError of [
    { code: 10_000, message: "Authentication error" },
    { code: 10_042, message: "Please enable R2 for this jurisdiction" },
  ]) {
    assert.equal(await check(world({ deniedError })), undefined);
    assert.ok(requests.some((line) => line.includes("/r2/buckets")));
  }
});

await test("moving an installed media host stops unless the change is confirmed", async () => {
  const installed = world({
    buckets: { "podstead-public": ["feeds.example.com"], "podstead-private": [] },
  });

  const message = await check(installed);

  assert.match(
    message,
    /mediaHost would change from feeds\.example\.com to podcasts\.example\.com/,
  );
  assert.match(message, /no redirect/);
  assert.match(message, /--confirm-media-host-change/);
  assert.match(message, /#choosing-your-hostnames/);
  assert.equal(await check(installed, { confirmMediaHostChange: true }), undefined);
});
