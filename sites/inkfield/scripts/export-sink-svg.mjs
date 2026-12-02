import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const output = "outputs/sink";

await mkdir(output, { recursive: true });

const browser = await chromium.launch({ headless: true, channel: "chrome" });

try {
  const page = await browser.newPage({
    viewport: { width: 1000, height: 1200 },
  });

  await page.goto("http://127.0.0.1:4173/?scene=sink");

  const result = await page.evaluate(async () => {
    const { render } = await import("/src/engine/renderer.js");
    const { sink, SINK_SETTINGS } = await import("/src/art/sink.js");
    const scene = sink();
    const scale = 1.5;
    const width = Math.round(scene.width * scale);
    const height = Math.round(scene.height * scale);
    const stride = width + 1;
    const color = "#A60079";
    const parts = [];
    let totalContours = 0;
    let totalNodes = 0;

    function simplify(points, tolerance = 0.32 * scale) {
      const kept = new Uint8Array(points.length);
      kept[0] = kept[points.length - 1] = 1;
      const work = [[0, points.length - 1]];

      while (work.length) {
        const [start, end] = work.pop();

        const a = points[start],
          b = points[end];

        const dx = b[0] - a[0],
          dy = b[1] - a[1];

        const length = dx * dx + dy * dy;

        let furthest = -1,
          maximum = tolerance * tolerance;

        for (let i = start + 1; i < end; i++) {
          const p = points[i];

          const t = length
            ? Math.max(
                0,
                Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length),
              )
            : 0;

          const distance =
            (p[0] - a[0] - t * dx) ** 2 + (p[1] - a[1] - t * dy) ** 2;

          if (distance > maximum) {
            maximum = distance;
            furthest = i;
          }
        }

        if (furthest >= 0) {
          kept[furthest] = 1;
          work.push([start, furthest], [furthest, end]);
        }
      }

      return points.filter((_, i) => kept[i]);
    }

    function trace(alpha) {
      const edges = new Map();

      function edge(x, y, direction) {
        const id = y * stride + x;
        edges.set(id, (edges.get(id) ?? 0) | (1 << direction));
      }

      for (let y = 0; y < height; y++)
        {for (let x = 0; x < width; x++) {
          const p = y * width + x;

          if (!alpha[p]) {continue;}
          if (y === 0 || !alpha[p - width]) {edge(x, y, 0);}
          if (x === width - 1 || !alpha[p + 1]) {edge(x + 1, y, 1);}
          if (y === height - 1 || !alpha[p + width]) {edge(x + 1, y + 1, 2);}
          if (x === 0 || !alpha[p - 1]) {edge(x, y + 1, 3);}
        }}

      const contours = [];

      while (edges.size) {
        const start = edges.keys().next().value;
        let vertex = start;
        let direction = [0, 1, 2, 3].find((d) => edges.get(start) & (1 << d));
        const points = [];

        do {
          points.push([vertex % stride, Math.floor(vertex / stride)]);
          const remaining = edges.get(vertex) & ~(1 << direction);

          if (remaining) {edges.set(vertex, remaining);}
          else {edges.delete(vertex);}

          vertex += [1, stride, -1, -stride][direction];

          if (vertex === start) {break;}

          const choices = edges.get(vertex);

          if (!choices) {throw new Error("Open contour during SVG export");}

          direction = [
            (direction + 1) % 4,
            direction,
            (direction + 3) % 4,
            (direction + 2) % 4,
          ].find((d) => choices & (1 << d));
        } while (true);

        if (points.length < 4) {continue;}

        points.push(points[0]);
        const reduced = simplify(points);

        if (reduced.length >= 4) {contours.push(reduced);}
      }

      return contours;
    }

    for (const [index, mark] of scene.marks.entries()) {
      if (mark.color === "paper") {continue;}

      const canvas = document.createElement("canvas");
      render(
        canvas,
        {
          ...scene,
          marks: [
            mark,
            ...scene.marks.slice(index + 1).filter((m) => m.color === "paper"),
          ],
        },
        { ...SINK_SETTINGS, paper: "transparent", scale },
      );

      const pixels = canvas
        .getContext("2d")
        .getImageData(0, 0, width, height).data;

      const alpha = new Uint8Array(width * height);

      for (let i = 0; i < alpha.length; i++)
        {alpha[i] = pixels[i * 4 + 3] >= 120 ? 1 : 0;}

      const contours = trace(alpha);

      if (!contours.length) {continue;}

      const d = contours
        .map((points) => {
          totalContours++;
          totalNodes += points.length - 1;

          return (
            points
              .slice(0, -1)
              .map(
                (p, i) =>
                  `${i ? "L" : "M"}${(p[0] / scale).toFixed(2)} ${(p[1] / scale).toFixed(2)}`,
              )
              .join("") + "Z"
          );
        })
        .join("");

      const name = mark.id.replace("sink/", "").replaceAll("/", " — ");
      const id = mark.id.replaceAll("/", "-");
      parts.push(
        `<path id="${id}" data-mark="${mark.kind}" fill-rule="evenodd" d="${d}"><title>${name}</title></path>`,
      );
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}"><title>Kitchen sink — editable single-color vectors</title><desc>Every feature you need. Hand-drawn sink with running water and lettering projected onto both faces. Transparent background. Each ink mark is an editable vector path; strokes are outlined. Fine dry-media grain is represented by vector cutouts.</desc><g id="kitchen-sink" fill="${color}">${parts.join("")}</g></svg>`;
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const img = new Image();
    const objectUrl = URL.createObjectURL(blob);
    img.src = objectUrl;
    await img.decode();
    const preview = document.createElement("canvas");
    preview.width = width;
    preview.height = height;
    const context = preview.getContext("2d");
    context.drawImage(img, 0, 0, width, height);
    const vectorPixels = context.getImageData(0, 0, width, height).data;
    const original = document.createElement("canvas");
    render(original, scene, { ...SINK_SETTINGS, paper: "transparent", scale });

    const originalPixels = original
      .getContext("2d")
      .getImageData(0, 0, width, height).data;

    let intersection = 0,
      union = 0,
      colored = 0;

    for (let i = 0; i < vectorPixels.length; i += 4) {
      const a = vectorPixels[i + 3] >= 120;
      const b = originalPixels[i + 3] >= 120;

      if (a && b) {intersection++;}

      if (a || b) {union++;}

      if (
        vectorPixels[i + 3] &&
        (Math.abs(vectorPixels[i] - 166) > 2 ||
          Math.abs(vectorPixels[i + 1] - 0) > 2 ||
          Math.abs(vectorPixels[i + 2] - 121) > 2) &&
        vectorPixels[i + 3] > 100
      )
        {colored++;}
    }

    const transparent = preview.toDataURL("image/png").split(",")[1];
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#FF4ECF";
    context.fillRect(0, 0, width, height);
    const pink = preview.toDataURL("image/png").split(",")[1];
    URL.revokeObjectURL(objectUrl);

    return {
      svg,
      transparent,
      pink,
      validation: {
        paths: parts.length,
        contours: totalContours,
        nodes: totalNodes,
        foregroundOverlap: intersection / union,
        alphaAtCorner: vectorPixels[3],
        unexpectedColorPixels: colored,
      },
    };
  });

  assert.equal(result.validation.alphaAtCorner, 0);
  assert(result.validation.foregroundOverlap > 0.94);
  assert(!/<(?:image|mask|filter|clipPath)\b/.test(result.svg));
  assert(result.validation.paths > 30);
  await writeFile(`${output}/sink-editable.svg`, result.svg);
  await writeFile(
    `${output}/sink-editable-preview.png`,
    Buffer.from(result.pink, "base64"),
  );
  await writeFile(
    `${output}/sink-editable-transparent.png`,
    Buffer.from(result.transparent, "base64"),
  );
  await writeFile(
    `${output}/sink-editable-verification.json`,
    JSON.stringify(result.validation, null, 2),
  );
  console.log(
    JSON.stringify(
      { ...result.validation, bytes: Buffer.byteLength(result.svg) },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
