import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { execFileSync } from "node:child_process";
import { relative } from "node:path";
import { parseArgs } from "node:util";
import { readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { Schema } from "effect";
import { storageCases } from "./cloudflare-cases";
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
  pendingQueries: Schema.Number,
});

type Counters = typeof Counters.Type;

async function request(path: string, action: string) {
  const response = await worker.dispatchFetch(`http://benchmark${path}&action=${action}`);
  assert.equal(response.status, 200, await response.text());

  return response;
}

async function measure(path: string, action: string, expected: number, id: string) {
  const timings: Array<number> = [];
  let counters: Counters | undefined;

  for (let i = 0; i < 23; i++) {
    if (
      ["publication", "retry-show", "retry-episode", "index-build", "index-upgrade"].includes(
        action,
      )
    ) {
      await request(path, `prepare-${action}`);
    }

    const start = performance.now();
    const response = await worker.dispatchFetch(`http://benchmark${path}&action=${action}`);

    if (response.status !== 200) {
      throw new Error(await response.text());
    }

    const result = Schema.decodeUnknownSync(Counters)(await response.json());
    const elapsed = performance.now() - start;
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

  return { result: summarize(id, timings), counters };
}

try {
  const results: Array<Result> = [];
  const operations: Array<{ id: string } & Counters> = [];

  for (const count of [10, 100, 1000]) {
    for (const item of storageCases(count)) {
      const { fixture, action } = item;
      const path = `/${action}-${fixture}-${count}?count=${count}&fixture=${fixture}`;
      await request(path, "seed");

      const { result, counters } = await measure(
        path,
        action,
        item.expected,
        `${action}/${fixture}-${count}`,
      );

      if (action.startsWith("index-")) {
        await request(path, "verify-indexes");
      }

      if (!sourceRef) {
        for (const counter of [
          "rowsRead",
          "rowsWritten",
          "revisionQueries",
          "pendingQueries",
        ] as const) {
          assert.ok(
            counters[counter] <= item[counter],
            `${result.id} exceeded its ${counter} budget: ${counters[counter]} > ${item[counter]}`,
          );
        }

        assert.ok(result.p95Ms < 2500, `${result.id} exceeded its local latency budget`);
      }

      results.push(result);
      operations.push({ id: result.id, ...counters });
      process.stdout.write(
        `${result.id}: ${result.medianMs.toFixed(2)} ms, ${counters.rowsRead} rows read, ${counters.rowsWritten} rows written, ${counters.pendingQueries} pending queries\n`,
      );
    }
  }

  const { version } = Schema.decodeUnknownSync(Schema.Struct({ version: Schema.String }))(
    JSON.parse(await readFile("node_modules/workerd/package.json", "utf8")),
  );

  const report = benchmarkReport("cloudflare-storage-v2", results, `workerd-${version}`);
  await writeReport(values.output, { ...report, commit: sourceRef ?? report.commit });
  await writeFile(
    values.output.replace(/\.json$/, "") + ".operations.json",
    JSON.stringify(operations, null, 2) + "\n",
  );
} finally {
  await worker.dispose();
}
