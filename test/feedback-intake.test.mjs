import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { tsImport } from "tsx/esm/api";

const { receiveFeedback, sourceKey, maxBytes } = await tsImport(
  "../apps/feedback-intake/src/intake.ts",
  import.meta.url,
);

const { retentionDays } = await tsImport("../apps/feedback-intake/src/limits.ts", import.meta.url);

const now = Date.parse("2026-12-06T12:05:00.000Z");

const report = {
  version: 2,
  id: "report-1",
  installation: "install-1",
  createdAt: "2026-12-06T12:00:00.000Z",
  podsteadVersion: "0.1.0",
  redactions: 1,
  details: {
    area: "docs",
    impact: "slowed",
    summary: "The install guide skipped the sign-in step; see https://studio.example.com/setup.",
    suggestion: null,
    operation: null,
  },
};

const memoryBucket = () => {
  const objects = new Map();

  return {
    objects,
    head: (key) => Promise.resolve(objects.has(key) ? { key } : null),
    put: (key, value) => {
      objects.set(key, value);

      return Promise.resolve({ key });
    },
  };
};

const limiter = (allowed = Infinity) => {
  const keys = [];

  return {
    keys,
    limit: ({ key }) => {
      keys.push(key);

      return Promise.resolve({ success: keys.length <= allowed });
    },
  };
};

const guards = (overrides = {}) => ({
  source: limiter(),
  installation: limiter(),
  admit: () => Promise.resolve(true),
  now: () => now,
  ...overrides,
});

const post = (bucket, body, options = {}) => {
  const { path = "/v1/reports", method = "POST", headers = {}, guard = guards() } = options;

  return receiveFeedback(
    new Request(`https://intake.example.test${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: method === "POST" ? body : undefined,
    }),
    bucket,
    guard,
  );
};

await test("intake stores valid reports privately and redacts again", async () => {
  const bucket = memoryBucket();
  const response = await post(bucket, JSON.stringify(report));

  assert.equal(response.status, 202);
  assert.deepEqual([...bucket.objects.keys()], ["reports/2026-12-06/install-1/report-1.json"]);

  const stored = JSON.parse(bucket.objects.get("reports/2026-12-06/install-1/report-1.json"));

  assert.equal(stored.redactions, 2);
  assert.equal(stored.details.summary.includes("studio.example.com"), false);
  assert.equal((await post(bucket, JSON.stringify(report))).status, 409);
});

await test("intake rejects other paths, methods, types, bad shapes and oversized bodies", async () => {
  const bucket = memoryBucket();
  const json = JSON.stringify(report);

  assert.equal((await post(bucket, "{}", { path: "/v1/other" })).status, 404);
  assert.equal((await post(bucket, undefined, { method: "GET" })).status, 405);
  assert.equal(
    (await post(bucket, json, { headers: { "Content-Type": "text/plain" } })).status,
    415,
  );
  assert.equal((await post(bucket, JSON.stringify({ ...report, version: 1 }))).status, 400);
  assert.equal((await post(bucket, JSON.stringify({ ...report, extra: "x" }))).status, 400);
  assert.equal(
    (await post(bucket, JSON.stringify({ ...report, extra: "x".repeat(20_000) }))).status,
    413,
  );
  assert.equal(
    (await post(bucket, json, { headers: { "Content-Length": String(maxBytes + 1) } })).status,
    413,
  );
  assert.equal((await post(bucket, "not json")).status, 400);
  assert.equal(bucket.objects.size, 0);
});

await test("intake stops reading a streamed body once it passes the size cap", async () => {
  let pulls = 0;
  const chunk = new Uint8Array(4096).fill(32);

  const body = new ReadableStream({
    pull(controller) {
      pulls += 1;
      controller.enqueue(chunk);
    },
  });

  const response = await receiveFeedback(
    new Request("https://intake.example.test/v1/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      duplex: "half",
    }),
    memoryBucket(),
    guards(),
  );

  assert.equal(response.status, 413);
  assert.ok(pulls <= Math.ceil(maxBytes / chunk.byteLength) + 2);
});

await test("intake rejects reports dated too far in the past or future", async () => {
  const bucket = memoryBucket();

  for (const createdAt of ["2026-11-20T12:00:00.000Z", "2026-12-06T13:00:00.000Z"]) {
    assert.equal((await post(bucket, JSON.stringify({ ...report, createdAt }))).status, 422);
  }

  assert.equal(bucket.objects.size, 0);
});

await test("intake rate limits by sending Worker, IP and installation", async () => {
  const bucket = memoryBucket();
  const source = limiter(1);
  const guard = guards({ source });

  assert.equal(
    (
      await post(bucket, JSON.stringify(report), {
        headers: { "CF-Worker": "Studio.Example" },
        guard,
      })
    ).status,
    202,
  );

  const limited = await post(bucket, JSON.stringify({ ...report, id: "report-2" }), { guard });

  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "60");
  assert.deepEqual(source.keys, ["worker:studio.example", "ip:unknown"]);

  const installation = limiter(0);

  const byInstallation = await post(bucket, JSON.stringify({ ...report, id: "report-3" }), {
    guard: guards({ installation }),
  });

  assert.equal(byInstallation.status, 429);
  assert.deepEqual(installation.keys, ["install-1"]);
  assert.equal(bucket.objects.size, 1);
  assert.equal(
    sourceKey(new Request("https://x.test", { headers: { "CF-Connecting-IP": "203.0.113.9" } })),
    "ip:203.0.113.9",
  );
});

await test("intake stops storing once the daily quota is spent and says when to retry", async () => {
  const bucket = memoryBucket();
  const calls = [];

  const response = await post(bucket, JSON.stringify(report), {
    guard: guards({
      admit: (installation, day) => {
        calls.push([installation, day]);

        return Promise.resolve(false);
      },
    }),
  });

  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), String(12 * 3600 - 5 * 60));
  assert.deepEqual(calls, [["install-1", "2026-12-06"]]);
  assert.equal(bucket.objects.size, 0);
});

await test("the bucket lifecycle rule expires reports after the retention period", async () => {
  const rules = JSON.parse(
    await readFile(new URL("../apps/feedback-intake/lifecycle.json", import.meta.url), "utf8"),
  );

  assert.deepEqual(rules[0].conditions, { prefix: "reports/" });
  assert.equal(rules[0].deleteObjectsTransition.condition.maxAge, retentionDays * 86_400);
});
