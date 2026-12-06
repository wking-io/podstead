import { test } from "node:test";
import assert from "node:assert/strict";
import { tsImport } from "tsx/esm/api";

const { receiveFeedback } = await tsImport(
  "../apps/feedback-intake/src/intake.ts",
  import.meta.url,
);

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

const post = (bucket, body, path = "/v1/reports", method = "POST") =>
  receiveFeedback(
    new Request(`https://intake.example.test${path}`, {
      method,
      body: method === "POST" ? body : undefined,
    }),
    bucket,
  );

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

await test("intake rejects other paths, methods, bad shapes and oversized bodies", async () => {
  const bucket = memoryBucket();

  assert.equal((await post(bucket, "{}", "/v1/other")).status, 404);
  assert.equal((await post(bucket, undefined, "/v1/reports", "GET")).status, 405);
  assert.equal((await post(bucket, JSON.stringify({ ...report, version: 1 }))).status, 400);
  assert.equal(
    (await post(bucket, JSON.stringify({ ...report, extra: "x".repeat(20_000) }))).status,
    413,
  );
  assert.equal((await post(bucket, "not json")).status, 400);
  assert.equal(bucket.objects.size, 0);
});
