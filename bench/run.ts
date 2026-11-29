import assert from "node:assert/strict";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { suites } from "./catalog";
import { coverage, measure } from "./harness";
import { sdkBenchmarks } from "./sdk";
import { compare, benchmarkReport, readReport, writeReport } from "./report";

const { values } = parseArgs({
  options: {
    output: { type: "string", default: "test-results/benchmarks/states.json" },
    baseline: { type: "string" },
    samples: { type: "string", default: "25" },
    check: { type: "boolean", default: false },
  },
});

if (values.baseline) {
  assert.notEqual(
    resolve(values.output),
    resolve(values.baseline),
    "Output must not overwrite the comparison baseline.",
  );
}

const previous = values.baseline ? await readReport(values.baseline) : null;

const samples = Number(values.samples);

assert.ok(Number.isInteger(samples) && samples >= 5 && samples <= 200, "Use 5–200 samples.");

coverage(suites);

const results = suites.flatMap((suite) =>
  Object.entries(suite.states).flatMap(([state, cases]) =>
    cases.map((item) => measure(`${suite.name}/${state}/${item.name}`, item, samples)),
  ),
);

results.push(...(await sdkBenchmarks(samples)));

const report = benchmarkReport("states-v1", results);

await writeReport(values.output, report);

process.stdout.write(
  `${results.length} benchmarks across ${suites.length} suites. Results: ${values.output}\n`,
);

const slowest = [...results].sort((a, b) => b.p95Ms - a.p95Ms).slice(0, 8);

for (const result of slowest) {
  process.stdout.write(
    `${result.id}: median ${result.medianMs.toFixed(4)} ms, p95 ${result.p95Ms.toFixed(4)} ms\n`,
  );
}

if (values.check) {
  const overBudget = results.flatMap((r) =>
    r.p95Ms > (r.mode === "batch-average" ? 25 : 500) ? [r.id] : [],
  );

  assert.deepEqual(overBudget, [], "Performance budget exceeded. Inspect the recorded results.");
}

if (previous) {
  assert.deepEqual(
    compare(report, previous),
    [],
    "Performance regression against the supplied baseline.",
  );
}
