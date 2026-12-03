import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

export type Scenario = { name: string; expected: string; run: () => string };

export type Cases = readonly [Scenario, ...Array<Scenario>];

export type Suite = { name: string; states: Record<string, Cases> };

export type Result = {
  id: string;
  mode: "batch-average" | "operation";
  samples: number;
  iterations: number;
  medianMs: number;
  p95Ms: number;
  minMs: number;
  maxMs: number;
};

export function suite(name: string, states: Record<string, Cases>): Suite {
  return { name, states };
}

export function scenario(name: string, expected: string, run: () => string): Scenario {
  return { name, expected, run };
}

export function summarize(
  id: string,
  values: Array<number>,
  iterations = 1,
  mode: Result["mode"] = "operation",
): Result {
  assert.ok(values.length >= 5, "At least five samples are required.");
  assert.ok(
    values.every((value) => Number.isFinite(value) && value >= 0),
    "Invalid timing sample.",
  );
  const ordered = [...values].sort((a, b) => a - b);
  const percentile = (fraction: number) => ordered[Math.ceil(ordered.length * fraction) - 1];
  const max = ordered.at(-1);
  assert.ok(max !== undefined);

  return {
    id,
    mode,
    samples: ordered.length,
    iterations,
    medianMs: percentile(0.5),
    p95Ms: percentile(0.95),
    minMs: ordered[0],
    maxMs: max,
  };
}

function batch(item: Scenario, iterations: number) {
  let value = "";
  let consumed = 0;
  const start = performance.now();

  for (let i = 0; i < iterations; i++) {
    value = item.run();
    consumed += value.length;
  }

  const elapsed = performance.now() - start;
  assert.equal(value, item.expected, item.name);
  assert.equal(consumed, item.expected.length * iterations, item.name);

  return elapsed;
}

const calibration = { minimumMs: 2, minimumIterations: 16, maximumIterations: 65_536, trials: 3 };

function fastestBatch(item: Scenario, iterations: number) {
  return Math.min(...Array.from({ length: calibration.trials }, () => batch(item, iterations)));
}

export function batchIterations(item: Scenario) {
  let iterations = calibration.minimumIterations;

  while (
    iterations < calibration.maximumIterations &&
    fastestBatch(item, iterations) < calibration.minimumMs
  ) {
    iterations *= 2;
  }

  return iterations;
}

export function measure(id: string, item: Scenario, samples: number) {
  assert.equal(item.run(), item.expected, id);
  const iterations = batchIterations(item);

  for (let i = 0; i < 5; i++) {
    batch(item, iterations);
  }

  const values = Array.from({ length: samples }, () => batch(item, iterations) / iterations);

  return summarize(id, values, iterations, "batch-average");
}

export function rejected(run: () => object, message: RegExp): string {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof Error);
    assert.match(error.message, message);

    return "rejected";
  }

  throw new Error("Expected the production transition to reject this event.");
}

export function coverage(suites: ReadonlyArray<Suite>) {
  const ids = suites.flatMap((suite) =>
    Object.entries(suite.states).flatMap(([state, cases]) => {
      assert.ok(cases.length, `${suite.name}/${state} has no benchmark.`);

      return cases.map((item) => `${suite.name}/${state}/${item.name}`);
    }),
  );

  assert.equal(new Set(ids).size, ids.length, "Benchmark IDs must be unique.");

  return ids;
}
