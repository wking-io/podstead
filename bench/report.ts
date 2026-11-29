import assert from "node:assert/strict";
import { Schema } from "effect";
import { cpus, platform, arch, release } from "node:os";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Result } from "./harness";

const nonnegative = Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0));

const positiveInteger = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1));

const ResultSchema = Schema.Struct({
  id: Schema.String,
  mode: Schema.Literals(["batch-average", "operation"]),
  samples: positiveInteger,
  iterations: positiveInteger,
  medianMs: nonnegative,
  p95Ms: nonnegative,
  minMs: nonnegative,
  maxMs: nonnegative,
});

const ReportSchema = Schema.Struct({
  version: Schema.Literal(1),
  profile: Schema.String,
  commit: Schema.String,
  dirty: Schema.Boolean,
  createdAt: Schema.String,
  environment: Schema.Struct({
    platform: Schema.String,
    arch: Schema.String,
    cpu: Schema.String,
    node: Schema.String,
    osRelease: Schema.String,
    runtime: Schema.String,
  }),
  results: Schema.Array(ResultSchema),
});

export type Report = typeof ReportSchema.Type;

export function benchmarkReport(profile: string, results: Array<Result>, runtime = "node"): Report {
  return {
    version: 1,
    profile,
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    dirty:
      execFileSync(
        "git",
        ["status", "--porcelain", "--untracked-files=normal", "--", ".", ":(exclude)sites/landing"],
        { encoding: "utf8" },
      ).trim().length > 0,
    createdAt: new Date().toISOString(),
    environment: {
      platform: platform(),
      arch: arch(),
      cpu: cpus()[0].model,
      node: process.version,
      osRelease: release(),
      runtime,
    },
    results,
  };
}

export function compare(current: Report, previous: Report, ratio = 1.5, floorMs = 0.005) {
  assert.deepEqual(
    current.environment,
    previous.environment,
    "Compare baselines from the same CPU, OS, architecture and Node version.",
  );
  assert.equal(current.profile, previous.profile, "Benchmark profiles differ.");

  for (const report of [current, previous]) {
    assert.equal(
      new Set(report.results.map((result) => result.id)).size,
      report.results.length,
      "Duplicate benchmark IDs in report.",
    );
  }

  assert.deepEqual(
    current.results.map((r) => r.id).sort(),
    previous.results.map((r) => r.id).sort(),
    "Baseline cases changed. Review and record a new baseline.",
  );

  return current.results.flatMap((result) => {
    const prior = previous.results.find((p) => p.id === result.id);
    assert.ok(prior);
    assert.equal(result.mode, prior.mode, "Measurement modes differ.");
    assert.equal(result.samples, prior.samples, "Sample counts differ.");

    return result.p95Ms > prior.p95Ms * ratio && result.p95Ms - prior.p95Ms > floorMs
      ? [result.id]
      : [];
  });
}

export async function readReport(path: string) {
  return Schema.decodeUnknownSync(ReportSchema)(JSON.parse(await readFile(path, "utf8")));
}

export function markdown(report: Report) {
  const rows = report.results.map(
    (r) =>
      `| ${r.id} | ${r.medianMs.toFixed(4)} | ${r.p95Ms.toFixed(4)} | ${r.samples} × ${r.iterations} |`,
  );

  return `# Performance benchmarks\n\nProfile: ${report.profile}. Commit: ${report.commit}${report.dirty ? " (working tree modified)" : ""}.\n\n${report.environment.platform}/${report.environment.arch}, ${report.environment.cpu}, Node ${report.environment.node}; ${report.environment.runtime}; OS ${report.environment.osRelease}.\n\nTimes are milliseconds. Batch-average percentiles describe repeated batch means, not request tail latency.\n\n| Case | Median | p95 | Samples × operations |\n| --- | ---: | ---: | ---: |\n${rows.join("\n")}\n`;
}

export async function writeReport(path: string, report: Report) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(report, null, 2) + "\n");
  await writeFile(path.replace(/\.json$/, "") + ".md", markdown(report));
}
