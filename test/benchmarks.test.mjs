import assert from "node:assert/strict";
import { test } from "node:test";
import { tsImport } from "tsx/esm/api";

const { summarize, coverage, measure, batchIterations } = await tsImport(
  "../bench/harness.ts",
  import.meta.url,
);

const { compare } = await tsImport("../bench/report.ts", import.meta.url);

const { suites } = await tsImport("../bench/catalog.ts", import.meta.url);

await test("every registered state benchmark exercises its production outcome", () => {
  assert.equal(coverage(suites).length, 121);

  for (const suite of suites) {
    for (const [state, cases] of Object.entries(suite.states)) {
      for (const item of cases) {
        assert.equal(item.run(), item.expected, `${suite.name}/${state}/${item.name}`);
      }
    }
  }

  assert.throws(() => coverage([{ name: "missing", states: { idle: [] } }]), /no benchmark/);
  assert.throws(() => coverage([suites[0], suites[0]]), /unique/);
});

await test("timing summaries retain units and reject invalid observations", () => {
  const result = summarize("example", [5, 1, 4, 2, 3]);
  assert.deepEqual(result, {
    id: "example",
    mode: "operation",
    samples: 5,
    iterations: 1,
    medianMs: 3,
    p95Ms: 5,
    minMs: 1,
    maxMs: 5,
  });
  assert.throws(() => summarize("empty", []), /five/);
  assert.throws(() => summarize("nan", [1, 2, 3, 4, Number.NaN]), /Invalid/);
  assert.throws(() => summarize("negative", [1, 2, 3, 4, -1]), /Invalid/);
  assert.throws(() => measure("bad", { name: "bad", expected: "ready", run: () => "failed" }, 5));
});

const busy = (ms) => {
  const until = performance.now() + ms;

  while (performance.now() < until) {
    continue;
  }

  return "ready";
};

await test("batch calibration resists a stalled trial and spreads slow operations", () => {
  let calls = 0;

  const stallOnce = { name: "stall-once", expected: "ready", run: () => busy(calls++ ? 0 : 10) };

  assert.ok(batchIterations(stallOnce) >= 1024);
  assert.equal(batchIterations({ name: "slow", expected: "ready", run: () => busy(1) }), 16);
});

const report = (p95Ms) => ({
  version: 1,
  profile: "test",
  commit: "test",
  dirty: false,
  createdAt: "2026-11-28T00:00:00Z",
  environment: {
    platform: "test",
    arch: "test",
    cpu: "test",
    node: "test",
    osRelease: "test",
    runtime: "node",
  },
  results: [{ ...summarize("example", [1, 1, 1, 1, 1]), p95Ms }],
});

await test("baseline comparison tolerates noise but catches material regressions", () => {
  assert.deepEqual(compare(report(1.2), report(1)), []);
  assert.deepEqual(compare(report(2), report(1)), ["example"]);
  assert.deepEqual(compare(report(0.004), report(0.001)), []);
});

await test("baseline comparison refuses incompatible machines, samples and coverage", () => {
  const baseline = report(1);
  assert.throws(
    () =>
      compare({ ...baseline, environment: { ...baseline.environment, cpu: "other" } }, baseline),
    /same CPU/,
  );
  assert.throws(() => compare({ ...baseline, profile: "other" }, baseline), /profiles differ/);
  assert.throws(() => compare({ ...baseline, results: [] }, baseline), /cases changed/);
  assert.throws(
    () => compare({ ...baseline, results: [{ ...baseline.results[0], samples: 10 }] }, baseline),
    /Sample counts/,
  );
  assert.throws(
    () =>
      compare(
        { ...baseline, results: [{ ...baseline.results[0], mode: "batch-average" }] },
        baseline,
      ),
    /modes differ/,
  );
});

await test("benchmark command refuses to overwrite its comparison baseline", async () => {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  await assert.rejects(
    promisify(execFile)(process.execPath, [
      "--import",
      "tsx",
      "bench/run.ts",
      "--output",
      "test-results/same.json",
      "--baseline",
      "test-results/same.json",
    ]),
    /must not overwrite/,
  );
});
