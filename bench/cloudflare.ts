import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { execFileSync } from "node:child_process";
import { relative } from "node:path";
import { parseArgs } from "node:util";
import { readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { Schema, Match } from "effect";
import { summarize } from "./harness";
import type { Result } from "./harness";
import { benchmarkReport, writeReport } from "./report";

const { values } = parseArgs({
  options: {
    "source-ref": { type: "string" },
    output: { type: "string", default: "test-results/benchmarks/cloudflare.json" },
  },
});

const sourceRef = values["source-ref"]
  ? execFileSync("git", ["rev-parse", "--verify", `${values["source-ref"]}^{commit}`], {
      encoding: "utf8",
    }).trim()
  : null;

const bundle = await build({
  plugins: sourceRef
    ? [
        {
          name: "recorded-production-source",
          setup(build) {
            build.onLoad({ filter: /\.tsx?$/ }, ({ path }) => {
              const file = relative(process.cwd(), path);

              if (!/^(src|apps|packages)\//.test(file)) {
                return;
              }

              return {
                contents: execFileSync("git", ["show", `${sourceRef}:${file}`], {
                  encoding: "utf8",
                }),
                loader: path.endsWith(".tsx") ? "tsx" : "ts",
              };
            });
          },
        },
      ]
    : [],
  entryPoints: ["bench/cloudflare-worker.ts"],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  external: ["cloudflare:workers", "node:*"],
  conditions: ["workerd", "worker", "browser"],
  write: false,
});

const worker = new Miniflare({
  telemetry: { enabled: false },
  workers: [
    {
      config: {
        name: "benchmark",
        compatibilityDate: "2026-11-16",
        compatibilityFlags: ["nodejs_compat"],
        manifest: {
          mainModule: "benchmark.mjs",
          modules: { "benchmark.mjs": { type: "esm", contents: bundle.outputFiles[0].text } },
        },
        env: {
          PUBLIC_BASE_URL: { type: "text", value: "https://media.example.com" },
          PUBLIC: { type: "r2", name: "PUBLIC" },
          PRIVATE: { type: "r2", name: "PRIVATE" },
          BENCHMARKS: {
            type: "durable-object",
            worker: "benchmark",
            exportName: "BenchmarkPodcast",
          },
        },
        exports: { BenchmarkPodcast: { type: "durable-object", storage: "sqlite" } },
      },
    },
  ],
});

const Counters = Schema.Struct({
  items: Schema.Number,
  rowsRead: Schema.Number,
  rowsWritten: Schema.Number,
  revisionQueries: Schema.Number,
});

type Counters = typeof Counters.Type;

async function request(path: string, action: string) {
  const response = await worker.dispatchFetch(`http://benchmark${path}&action=${action}`);
  assert.equal(response.status, 200, await response.text());

  return response;
}

async function measure(path: string, action: string, expected: number) {
  const timings: Array<number> = [];
  let counters: Counters | undefined;

  for (let i = 0; i < 23; i++) {
    if (action === "publication") {
      await request(path, "reset");
    }

    const start = performance.now();
    const response = await worker.dispatchFetch(`http://benchmark${path}&action=${action}`);
    const result = Schema.decodeUnknownSync(Counters)(await response.json());
    const elapsed = performance.now() - start;
    assert.equal(response.status, 200);
    assert.equal(result.items, expected);

    if (i >= 3) {
      timings.push(elapsed);

      if (counters) {
        assert.deepEqual(result, counters, "Storage work must be stable across measured samples.");
      }

      counters = result;
    }
  }

  assert.ok(counters);

  return { result: summarize(`${action}/${path.split("?")[0].slice(1)}`, timings), counters };
}

try {
  const results: Array<Result> = [];
  const operations: Array<{ id: string } & Counters> = [];

  for (const count of [10, 100, 1000]) {
    for (const history of [true, false]) {
      const path = `/${history ? "history" : "archive"}-${count}?count=${count}&history=${history}`;
      await request(path, "seed");

      for (const action of history ? ["pending", "history", "episode"] : ["publication"]) {
        const expected = Match.value(action).pipe(
          Match.when("pending", () => 0),
          Match.when("history", () => Math.min(count, 50)),
          Match.when("episode", () => 1),
          Match.orElse(() => 10),
        );

        const { result, counters } = await measure(path, action, expected);

        if (!sourceRef) {
          const rowBudget = Match.value(action).pipe(
            Match.when("pending", () => 2),
            Match.when("history", () => 51),
            Match.when("episode", () => 10),
            Match.orElse(() => 24),
          );

          assert.ok(
            counters.rowsRead <= rowBudget,
            `${result.id} exceeded its storage-read budget`,
          );
          assert.ok(
            counters.revisionQueries <= (action === "publication" ? 11 : 0),
            `${result.id} exceeded its revision-read budget`,
          );
          assert.ok(result.p95Ms < 2500, `${result.id} exceeded its local latency budget`);
        }

        results.push(result);
        operations.push({ id: result.id, ...counters });
        process.stdout.write(
          `${result.id}: ${result.medianMs.toFixed(2)} ms, ${counters.rowsRead} rows read, ${counters.revisionQueries} revision queries\n`,
        );
      }
    }
  }

  const { version } = Schema.decodeUnknownSync(Schema.Struct({ version: Schema.String }))(
    JSON.parse(await readFile("node_modules/workerd/package.json", "utf8")),
  );

  const report = benchmarkReport("cloudflare-storage-v1", results, `workerd-${version}`);
  await writeReport(values.output, { ...report, commit: sourceRef ?? report.commit });
  await writeFile(
    values.output.replace(/\.json$/, "") + ".operations.json",
    JSON.stringify(operations, null, 2) + "\n",
  );
} finally {
  await worker.dispose();
}
