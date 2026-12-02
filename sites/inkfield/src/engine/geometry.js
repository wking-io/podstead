import { clamp } from "./random.js";

const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Open or closed Catmull–Rom gesture, returned as ordinary points. */
export function curve(points, { closed = false, tension = 0.75 } = {}) {
  if (points.length < 3) {return points.map((p) => [...p]);}

  const out = [],
    n = points.length;

  const at = (i) => points[closed ? (i + n) % n : clamp(i, 0, n - 1)];

  for (let i = 0; i < n - (closed ? 0 : 1); i++) {
    const a = at(i - 1),
      b = at(i),
      c = at(i + 1),
      d = at(i + 2);

    const steps = Math.max(4, Math.ceil(distance(b, c) / 3));

    for (let j = 0; j < steps; j++) {
      const t = j / steps,
        t2 = t * t,
        t3 = t2 * t;

      const h00 = 2 * t3 - 3 * t2 + 1,
        h10 = t3 - 2 * t2 + t,
        h01 = -2 * t3 + 3 * t2,
        h11 = t3 - t2;

      out.push(
        [0, 1].map(
          (k) =>
            h00 * b[k] +
            (h10 * (c[k] - a[k]) * tension) / 2 +
            h01 * c[k] +
            (h11 * (d[k] - b[k]) * tension) / 2,
        ),
      );
    }
  }

  out.push([...(closed ? points[0] : points[n - 1])]);

  return out;
}

/** Resample by distance, preserving optional [x, y, pressure] input. */
export function resample(points, spacing = 0.8, closed = false) {
  if (!Number.isFinite(spacing) || spacing <= 0)
    {throw new Error("Spacing must be positive");}

  if (!points.length) {return [];}

  if (points.some((p) => p.length < 2 || !p.every(Number.isFinite)))
    {throw new Error("Points must contain finite coordinates");}

  let source = points;

  if (closed && distance(points[0], points.at(-1)) > 0.001)
    {source = [...points, points[0]];}

  const out = [
    { x: source[0][0], y: source[0][1], p: source[0][2] ?? 1, s: 0 },
  ];

  let passed = 0,
    next = spacing;

  for (let i = 1; i < source.length; i++) {
    const a = source[i - 1],
      b = source[i],
      length = distance(a, b);

    if (!Number.isFinite(length) || (passed + length) / spacing > 200_000)
      {throw new Error("Stroke exceeds the 200,000 sample limit");}

    if (length < 1e-8) {continue;}

    while (next <= passed + length) {
      const t = (next - passed) / length;
      const xy = mix(a, b, t);
      out.push({
        x: xy[0],
        y: xy[1],
        p: (a[2] ?? 1) + ((b[2] ?? 1) - (a[2] ?? 1)) * t,
        s: next,
      });
      next += spacing;
    }

    passed += length;
  }

  const last = source.at(-1);

  if (passed - out.at(-1).s > 0.001)
    {out.push({ x: last[0], y: last[1], p: last[2] ?? 1, s: passed });}

  return out;
}

export function ellipse(cx, cy, rx, ry, rotation = 0) {
  const points = [],
    n = Math.max(30, Math.ceil((Math.PI * (rx + ry)) / 3));

  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2,
      x = Math.cos(a) * rx,
      y = Math.sin(a) * ry;

    points.push([
      cx + x * Math.cos(rotation) - y * Math.sin(rotation),
      cy + x * Math.sin(rotation) + y * Math.cos(rotation),
    ]);
  }

  return points;
}

export function transform(
  points,
  { x = 0, y = 0, scale = 1, rotation = 0 } = {},
) {
  const c = Math.cos(rotation),
    s = Math.sin(rotation);

  return points.map(([px, py, p]) =>
    p === undefined
      ? [x + (px * c - py * s) * scale, y + (px * s + py * c) * scale]
      : [x + (px * c - py * s) * scale, y + (px * s + py * c) * scale, p],
  );
}
