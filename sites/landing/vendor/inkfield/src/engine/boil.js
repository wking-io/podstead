import { hash, noise1 } from "./random.js";

export function traceNoise(distance, length, spacing, seed, closed) {
  const forward = noise1(distance / spacing, seed);

  if (!closed) {
    return forward;
  }

  const returning = noise1((distance - length) / spacing, seed);
  const progress = distance / length;

  return forward * (1 - progress) + returning * progress;
}

function validateBoil(frame, amount) {
  if (!Number.isInteger(frame) || frame < 0 || frame > 2) {
    throw new Error("Boil frame must be 0, 1, or 2");
  }

  if (!Number.isFinite(amount) || amount < 0 || amount > 2.5) {
    throw new Error("Boil amount must be between 0 and 2.5");
  }
}

export function boilScene(scene, { seed, frame = 0, amount = 1 } = {}) {
  validateBoil(frame, amount);

  if (frame === 0 || amount === 0) {
    return scene;
  }

  const outlines = new Map();

  for (const mark of scene.marks) {
    if (mark.kind === "stroke") {
      outlines.set(JSON.stringify([Boolean(mark.closed), mark.points]), mark.id);
    }
  }

  return {
    ...scene,
    marks: scene.marks.map((mark) => {
      const identity =
        mark.kind === "fill"
          ? (outlines.get(JSON.stringify([Boolean(mark.closed), mark.points])) ?? mark.id)
          : mark.id;

      return {
        ...mark,
        retrace: {
          seed: hash(`${seed}/tracing/${frame}/${identity}`),
          guideSeed: hash(`${seed}/${identity}`),
          amount,
        },
      };
    }),
  };
}
