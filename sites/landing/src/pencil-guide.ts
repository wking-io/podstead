export type PencilSample = [x: number, y: number, pressure: number];

type Direction = [x: number, y: number];

function direction(a: PencilSample, b: PencilSample): Direction {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);

  return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
}

function tangent(a: Direction, b: Direction): Direction {
  // Stop the curve at a sharp turn instead of looping past the pointer.
  if (a[0] * b[0] + a[1] * b[1] <= 0) {
    return [0, 0];
  }

  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

export function createPencilGuide(scale: number) {
  const points: Array<PencilSample> = [];
  const knots: Array<PencilSample> = [];
  let tailStart = 0;

  function appendSegment(index: number) {
    const start = knots[index];
    const end = knots[index + 1];
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    const steps = Math.ceil((length * scale) / 4);

    if (steps > 1) {
      const along = direction(start, end);
      const previous = knots[index - 1];
      const next = knots[index + 2];
      const from = previous ? tangent(direction(previous, start), along) : along;
      const to = next ? tangent(along, direction(end, next)) : along;

      // Scale the Hermite tangents to this segment so uneven input spacing cannot extend them.
      for (let step = 1; step < steps; step++) {
        const t = step / steps;
        const blend = t * t * (3 - 2 * t);
        const outgoing = length * t * (1 - t) ** 2;
        const incoming = -length * t * t * (1 - t);
        points.push([
          start[0] + (end[0] - start[0]) * blend + from[0] * outgoing + to[0] * incoming,
          start[1] + (end[1] - start[1]) * blend + from[1] * outgoing + to[1] * incoming,
          start[2] + (end[2] - start[2]) * t,
        ]);
      }
    }

    points.push(end);
  }

  function append(point: PencilSample) {
    const previous = points.at(-1);

    if (previous && Math.hypot(previous[0] - point[0], previous[1] - point[1]) * scale < 0.65) {
      return;
    }

    knots.push(point);

    if (knots.length === 1) {
      points.push(point);
      tailStart = points.length;

      return;
    }

    // A new sample supplies the outgoing direction for the previous segment.
    points.length = tailStart;

    if (knots.length > 2) {
      appendSegment(knots.length - 3);
    }

    tailStart = points.length;
    appendSegment(knots.length - 2);

    if (knots.length === 4) {
      knots.shift();
    }
  }

  return { points, append };
}
