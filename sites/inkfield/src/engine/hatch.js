import { curve } from "./geometry.js";
import { random } from "./random.js";

/** Parallel hand gestures clipped geometrically to a simple polygon, including concavities.
 * Stroke centerlines stay inside the polygon; allow half a nib-width of edge bleed.
 * Spacing and coordinates are logical page units. Angle is in radians.
 */
export function hatch(
  polygon,
  {
    id = "hatch",
    spacing = 6,
    angle = -Math.PI / 3,
    seed = "hatch",
    width = 1,
    tool = "graphite",
    irregularity = 0.6,
    color,
  } = {},
) {
  if (!Number.isFinite(spacing) || spacing < 0.5)
    {throw new Error("Hatch spacing must be at least 0.5");}

  if (
    !Array.isArray(polygon) ||
    polygon.length < 3 ||
    polygon.some(
      (p) => !Array.isArray(p) || p.length < 2 || !p.every(Number.isFinite),
    )
  )
    {throw new Error("Hatching needs a finite polygon");}

  if (!Number.isFinite(angle) || !Number.isFinite(irregularity))
    {throw new Error("Hatch angle and irregularity must be finite");}

  const c = Math.cos(angle),
    s = Math.sin(angle);

  const shape = polygon.map(([x, y]) => [x * c + y * s, -x * s + y * c]);

  const ys = shape.map((p) => p[1]),
    min = Math.min(...ys),
    max = Math.max(...ys);

  if ((max - min) / spacing > 10_000) {throw new Error("Too many hatch lines");}

  const marks = [];

  for (let row = Math.ceil(min / spacing); row * spacing < max; row++) {
    const rng = random(`${seed}/${id}/${row}`),
      y =
        row * spacing +
        (rng() - 0.5) * spacing * Math.min(1, Math.max(0, irregularity)) * 0.8;

    const intersections = [];

    for (let i = 0; i < shape.length; i++) {
      const a = shape[i],
        b = shape[(i + 1) % shape.length];

      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y))
        {intersections.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));}
    }

    intersections.sort((a, b) => a - b);

    for (let segment = 0; segment + 1 < intersections.length; segment += 2) {
      const a = intersections[segment],
        b = intersections[segment + 1],
        length = b - a;

      if (length < width * 2) {continue;}

      const inset =
        Math.min(length * 0.15, 1 + rng() * 2) * Math.max(0, irregularity);

      const xy = curve([
        [a + inset, y],
        [(a + b) / 2, y],
        [b - inset, y],
      ]);

      const points = xy.map(([x, py]) => [
        x * c - py * s,
        x * s + py * c,
        0.8 + rng() * 0.25,
      ]);

      marks.push({
        kind: "stroke",
        id: `${id}/${row}/${segment / 2}`,
        points,
        width,
        tool,
        ...(color ? { color } : {}),
      });
    }
  }

  return marks;
}
