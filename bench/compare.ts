import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { compare, readReport } from "./report";

const { values } = parseArgs({
  options: { baseline: { type: "string" }, current: { type: "string" } },
});

assert.ok(values.baseline && values.current, "Supply --baseline and --current report paths.");

const current = await readReport(values.current);

const previous = await readReport(values.baseline);

const regressions = compare(current, previous, 1.5, current.profile === "states-v1" ? 0.005 : 10);

process.stdout.write(
  `${current.results.length} comparable cases; ${regressions.length} regressions.\n`,
);

assert.deepEqual(regressions, [], "Performance regression against the supplied baseline.");
