import { Schema } from "effect";
import { Asset } from "../packages/contracts/src/index";
import { expect } from "@playwright/test";
import type { Page, APIRequestContext } from "@playwright/test";
import { performance } from "node:perf_hooks";
import { operationData } from "../test/operation-response";
import type { Operation } from "../packages/contracts/src/index";
import { summarize } from "./harness";
import type { Result } from "./harness";
import { benchmarkReport, writeReport } from "./report";

export const origin = "http://localhost:8788";

export const samples = 20;

export async function op<K extends Operation, T>(request: APIRequestContext, name: K, data: T) {
  const response = await request.post(`/api/v1/${name}`, { headers: { Origin: origin }, data });
  expect(response.ok(), await response.text()).toBe(true);

  return (await operationData(name, response)).value;
}

export async function repeated(
  id: string,
  run: () => Promise<void>,
  setup: () => Promise<void> = async () => {},
) {
  const values: Array<number> = [];

  for (let i = 0; i < samples + 3; i++) {
    await setup();
    const start = performance.now();
    await run();
    const elapsed = performance.now() - start;

    if (i >= 3) {
      values.push(elapsed);
    }
  }

  return summarize(id, values);
}

export async function paint(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      }),
  );
}

export async function saveResults(name: string, results: Array<Result>, page: Page) {
  const browser = page.context().browser();
  expect(browser).not.toBeNull();

  if (!browser) {
    throw new Error("Benchmark browser is missing.");
  }

  const report = benchmarkReport(`${name}-v1`, results, `chromium-${browser.version()}`);
  await writeReport(`test-results/benchmarks/${name}.json`, report);
  // Coarse ceilings catch stalls on shared CI hardware, not small timing noise.
  expect(
    results.flatMap((r) => (r.p95Ms > 2500 ? [r.id] : [])),
    "p95 workflow budget (2.5 seconds)",
  ).toEqual([]);
}

export async function uploadFile(
  request: APIRequestContext,
  slug: string,
  data: Buffer,
  type: Asset["type"],
) {
  const transfer = await op(request, "prepare_upload", {
    slug,
    type,
    bytes: data.length,
    idempotencyKey: crypto.randomUUID(),
  });

  const part = await request.put(`${transfer.partUrl}&part=1`, { data });
  expect(part.ok()).toBe(true);

  const receipt = Schema.decodeUnknownSync(
    Schema.Struct({ partNumber: Schema.Number, etag: Schema.String }),
  )(await part.json());

  const complete = await request.post(transfer.completeUrl, { data: [receipt] });
  expect(complete.ok()).toBe(true);

  return Schema.decodeUnknownSync(Asset)(await complete.json());
}

export async function readyShow(
  request: APIRequestContext,
  page: Page,
  slug: string,
  revision: number,
) {
  await page.goto("/");

  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1400;

    return canvas.toDataURL("image/png").split(",")[1];
  });

  const cover = await uploadFile(request, slug, Buffer.from(png, "base64"), "image/png");

  return op(request, "save_podcast", {
    slug,
    revision,
    show: {
      title: "Benchmark podcast",
      description: "Benchmark description",
      author: "Owner",
      email: "owner@example.com",
      cover,
      publicPages: true,
    },
    idempotencyKey: crypto.randomUUID(),
  });
}

export async function seed(request: APIRequestContext, page: Page) {
  const slug = `bench-${crypto.randomUUID().slice(0, 8)}`;
  await op(request, "create_podcast", {
    slug,
    title: "Benchmark podcast",
    idempotencyKey: crypto.randomUUID(),
  });
  const show = await readyShow(request, page, slug, 1);
  const audio = await uploadFile(request, slug, Buffer.from("ID3benchmark audio"), "audio/mpeg");

  const episode = await op(request, "save_episode", {
    slug,
    id: crypto.randomUUID(),
    revision: 0,
    episode: { title: "Benchmark episode", audio, duration: 10 },
    idempotencyKey: crypto.randomUUID(),
  });

  const release = await op(request, "prepare_release", {
    slug,
    showRevision: show.revision,
    episodeId: episode.id,
    episodeRevision: episode.revision,
    expectedShow: null,
    expectedEpisode: null,
    idempotencyKey: crypto.randomUUID(),
  });

  return { slug, show, episode, release };
}
