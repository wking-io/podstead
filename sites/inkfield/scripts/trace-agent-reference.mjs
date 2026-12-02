import { chromium } from "playwright";
import { writeFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";

await mkdir("outputs/agent-reference-trace", { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:4173/agent-head.html");

  const result = await page.evaluate(async () => {
    const img = new Image();
    img.src = "/outputs/agent-integrated/lettering-reference.png";
    await img.decode();

    const w = img.naturalWidth,
      h = img.naturalHeight;

    const source = document.createElement("canvas");
    source.width = w;
    source.height = h;
    const ctx = source.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const rgba = ctx.getImageData(0, 0, w, h).data;

    const labels = new Int32Array(w * h),
      queue = new Int32Array(w * h),
      components = new Map();

    const light = (i) => rgba[i * 4] + rgba[i * 4 + 1] + rgba[i * 4 + 2] > 480;
    let id = 0;

    for (let p = 0; p < labels.length; p++)
      {if (!labels[p] && light(p)) {
        id++;

        let read = 0,
          size = 1;

        queue[0] = p;
        labels[p] = id;

        let left = w,
          right = 0,
          top = h,
          bottom = 0;

        while (read < size) {
          const i = queue[read++],
            x = i % w,
            y = Math.floor(i / w);

          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);

          for (const n of [
            x ? i - 1 : -1,
            x < w - 1 ? i + 1 : -1,
            y ? i - w : -1,
            y < h - 1 ? i + w : -1,
          ])
            {if (n >= 0 && !labels[n] && light(n)) {
              labels[n] = id;
              queue[size++] = n;
            }}
        }

        components.set(id, { id, size, left, right, top, bottom });
      }}

    const area = (points) =>
      points.reduce((sum, p, i) => {
        const q = points[(i + 1) % points.length];

        return sum + p[0] * q[1] - q[0] * p[1];
      }, 0) / 2;

    const distance = (p, a, b) => {
      const dx = b[0] - a[0],
        dy = b[1] - a[1];

      const t = Math.max(
        0,
        Math.min(
          1,
          ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1),
        ),
      );

      return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    };

    function simplify(points, tolerance = 1.1) {
      if (points.length <= 2) {return points;}

      let max = 0,
        index = 0;

      for (let i = 1; i < points.length - 1; i++) {
        const d = distance(points[i], points[0], points.at(-1));

        if (d > max) {
          max = d;
          index = i;
        }
      }

      return max > tolerance
        ? [
            ...simplify(points.slice(0, index + 1), tolerance).slice(0, -1),
            ...simplify(points.slice(index), tolerance),
          ]
        : [points[0], points.at(-1)];
    }

    function smoothClosed(points) {
      let opposite = 1;

      for (let i = 2; i < points.length; i++)
        {if (
          Math.hypot(points[i][0] - points[0][0], points[i][1] - points[0][1]) >
          Math.hypot(
            points[opposite][0] - points[0][0],
            points[opposite][1] - points[0][1],
          )
        )
          {opposite = i;}}

      const reduced = [
        ...simplify(points.slice(0, opposite + 1)).slice(0, -1),
        ...simplify([...points.slice(opposite), points[0]]).slice(0, -1),
      ];

      return reduced.flatMap((a, i) => {
        const b = reduced[(i + 1) % reduced.length];

        return [
          [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25],
          [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75],
        ];
      });
    }

    function trace(componentId) {
      const box = components.get(componentId),
        stride = w + 1,
        edges = new Map();

      const edge = (x1, y1, x2, y2) => {
        const start = y1 * stride + x1,
          end = y2 * stride + x2;

        if (!edges.has(start)) {edges.set(start, []);}

        edges.get(start).push(end);
      };

      for (let y = box.top; y <= box.bottom; y++)
        {for (let x = box.left; x <= box.right; x++) {
          const i = y * w + x;

          if (labels[i] !== componentId) {continue;}
          if (y === 0 || labels[i - w] !== componentId) {edge(x, y, x + 1, y);}
          if (x === w - 1 || labels[i + 1] !== componentId)
            {edge(x + 1, y, x + 1, y + 1);}
          if (y === h - 1 || labels[i + w] !== componentId)
            {edge(x + 1, y + 1, x, y + 1);}
          if (x === 0 || labels[i - 1] !== componentId) {edge(x, y + 1, x, y);}
        }}

      const loops = [];

      while (edges.size) {
        const start = edges.keys().next().value;
        let current = start;
        const points = [];

        do {
          points.push([current % stride, Math.floor(current / stride)]);
          const next = edges.get(current);

          if (!next) {throw new Error("Broken contour");}

          const target = next.pop();

          if (!next.length) {edges.delete(current);}

          current = target;
        } while (current !== start);

        if (Math.abs(area(points)) > 50) {loops.push(smoothClosed(points));}
      }

      loops.sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));

      return { body: loops[0], counters: loops.slice(1), sourceBounds: box };
    }

    // These are the ten enclosed cream letter faces in the supplied image, in reading order.
    const specs = [
      { text: "AGENT", ids: [21, 19, 20, 18, 16], slope: 0.083 },
      { text: "FIRST", ids: [32, 31, 30, 29, 28], slope: 0.075 },
    ];

    const words = Object.fromEntries(
      specs.map(({ text, ids, slope }) => [
        text,
        {
          slope,
          letters: ids.map((id, i) => ({ letter: text[i], ...trace(id) })),
        },
      ]),
    );

    const proof = document.createElement("canvas");
    proof.width = 1280;
    proof.height = 730;
    const p = proof.getContext("2d");
    p.fillStyle = "#161616";
    p.fillRect(0, 0, 1280, 730);

    for (const word of Object.values(words))
      {for (const letter of word.letters) {
        for (const [i, points] of [letter.body, ...letter.counters].entries()) {
          p.fillStyle = i ? "#161616" : "#f9f3e5";
          p.beginPath();
          points.forEach(([x, y], j) => (j ? p.lineTo(x, y) : p.moveTo(x, y)));
          p.closePath();
          p.fill();
        }
      }}

    return { words, proof: proof.toDataURL().split(",")[1] };
  });

  assert.equal(result.words.AGENT.letters.length, 5);
  assert.equal(result.words.FIRST.letters.length, 5);

  for (const word of Object.values(result.words))
    {for (const letter of word.letters) {assert.ok(letter.body.length > 30);}}

  await writeFile(
    "src/art/agent-reference-words.js",
    `// Vector contours traced from the user's supplied earlier lettering, including its two different T shapes.\n// Generated by scripts/trace-agent-reference.mjs; all artwork remains native JavaScript geometry.\nexport const REFERENCE_WORDS = ${JSON.stringify(result.words)};\n`,
  );
  await writeFile(
    "outputs/agent-reference-trace/letter-shapes.png",
    Buffer.from(result.proof, "base64"),
  );
  console.log(
    "Traced all ten reference letter faces and their enclosed counters.",
  );
} finally {
  await browser.close();
}
