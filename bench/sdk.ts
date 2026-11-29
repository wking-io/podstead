import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { Effect, Schema } from "effect";
import { createClient } from "../packages/sdk/src/index";
import { summarize } from "./harness";
import type { Result } from "./harness";

async function runUpload(
  parts: number,
  received: number,
  state: "uploading" | "completed" | "aborted",
) {
  const source = new Blob([new Uint8Array(parts * 1024)]);

  const asset = {
    key: "uploads/benchmark-show/audio.mp3",
    bytes: source.size,
    type: "audio/mpeg" as const,
  };

  const saved = Array.from({ length: received }, (_, i) => ({
    partNumber: i + 1,
    etag: `part-${i + 1}`,
  }));

  const session = {
    ...asset,
    uploadId: "benchmark",
    state,
    partBytes: 1024,
    parts: saved,
    partUrl: "https://bench.invalid/part?upload=one",
    completeUrl: "https://bench.invalid/complete",
    abortUrl: "https://bench.invalid/abort",
  };

  let writes = 0;
  let completions = 0;

  const client = createClient({
    url: "https://bench.invalid",
    fetch: async (input, options) => {
      const url = Schema.decodeUnknownSync(Schema.String)(input);

      if (url.endsWith("/prepare_upload")) {
        return Response.json({ value: session });
      }

      if (options?.method === "PUT") {
        writes++;

        return Response.json({
          partNumber: Number(new URL(url).searchParams.get("part")),
          etag: "receipt",
        });
      }

      completions++;

      return Response.json(asset);
    },
  });

  const program = client.upload("benchmark-show", source, "audio/mpeg", "benchmark");
  const start = performance.now();

  if (state === "aborted") {
    await assert.rejects(Effect.runPromise(program), /aborted/);
  } else {
    assert.deepEqual(await Effect.runPromise(program), asset);
  }

  const elapsed = performance.now() - start;
  assert.equal(writes, state === "uploading" ? parts - received : 0);
  assert.equal(completions, state === "uploading" ? 1 : 0);

  return elapsed;
}

export async function sdkBenchmarks(samples: number): Promise<Array<Result>> {
  const results: Array<Result> = [];

  for (const [name, parts, received, state] of [
    ["sending-1", 1, 0, "uploading"],
    ["sending-10", 10, 0, "uploading"],
    ["sending-100", 100, 0, "uploading"],
    ["resume", 10, 9, "uploading"],
    ["completing", 10, 10, "uploading"],
    ["completed-replay", 10, 10, "completed"],
    ["aborted-rejection", 10, 0, "aborted"],
  ] as const) {
    for (let i = 0; i < 3; i++) {
      await runUpload(parts, received, state);
    }

    const values: Array<number> = [];

    for (let i = 0; i < samples; i++) {
      values.push(await runUpload(parts, received, state));
    }

    results.push(summarize(`sdk-upload/${name}`, values));
  }

  return results;
}
