import { initialEditor, transitionEditor } from "../sites/podstead/src/lifecycle";
import { render, presets, textMask, exportPng, encodePng } from "../sites/podstead/src/engine";

export async function fontReady() {
  const face = await new FontFace("Benchmark", "url(/__benchmark-font.woff2)").load();
  document.fonts.add(face);
  const loading = transitionEditor(initialEditor, { type: "font-requested" });
  const value = { face, family: "Benchmark", name: "Benchmark" };
  const iterations = 10_000;
  let completed = 0;
  const start = performance.now();

  for (let i = 0; i < iterations; i++) {
    const result = transitionEditor(loading, { type: "font-loaded", value });

    if (result.font.status === "ready") {
      completed++;
    }
  }

  return { elapsed: (performance.now() - start) / iterations, completed, iterations };
}

const benchmarkMask = textMask("PODSTEAD", "sans-serif", 0);

export function renderArtwork(width: number, empty = false) {
  const canvas = document.createElement("canvas");
  const mask = empty ? null : benchmarkMask;
  const start = performance.now();
  render(
    canvas,
    mask,
    presets.Elastic,
    { ink: "#111111", paper: "#ffffff", transparent: false },
    width,
  );

  return { elapsed: performance.now() - start, width: canvas.width, height: canvas.height };
}

export async function encodeArtwork(width: number) {
  const mask = benchmarkMask;
  const start = performance.now();

  const blob = await encodePng(
    mask,
    presets.Elastic,
    { ink: "#111111", paper: "#ffffff", transparent: false },
    width,
  );

  const elapsed = performance.now() - start;
  const bytes = new Uint8Array(await blob.arrayBuffer());

  return { elapsed, size: blob.size, type: blob.type, signature: Array.from(bytes.slice(0, 8)) };
}

export async function exportArtwork(width: number) {
  const mask = benchmarkMask;
  await exportPng(
    mask,
    presets.Elastic,
    { ink: "#111111", paper: "#ffffff", transparent: false },
    width,
    "benchmark",
  );
}

export let lastExport = Promise.resolve();

export function mountExportButton() {
  const button = document.createElement("button");
  button.textContent = "Export benchmark PNG";
  button.addEventListener("click", () => {
    lastExport = exportArtwork(1200);
  });
  document.querySelector("body")?.insertAdjacentElement("beforeend", button);
}
