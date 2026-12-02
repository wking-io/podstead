import { field, noise2, hash } from "./random.js";
import { prepareStroke } from "./renderer.js";

const SEED = "AGENT-HEAD-041";

/** Shared paper tooth, applied once after opaque marks and paper knockouts. */
export function makeDryTooth(
  canvas,
  { scale, grain = 1.15, textureScale = 1, seed: paperSeed = SEED },
) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const pixels = ctx.createImageData(width, height);
  const seed = hash(paperSeed);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x / scale / textureScale,
        py = y / scale / textureScale;

      const fine = field(Math.floor(px * 1.18), Math.floor(py * 1.18), seed);
      const fiber = noise2(px * 0.31, py * 0.76, seed + 1);
      const patch = noise2(px * 0.024, py * 0.031, seed + 2);
      const threshold = (0.045 + Math.max(0, patch - 0.46) * 0.75) * grain;
      const ridge = fine * 0.76 + fiber * 0.24;
      pixels.data[(y * width + x) * 4 + 3] =
        ridge < threshold ? 28 + (ridge / threshold) * 35 : 255;
    }
  }

  ctx.putImageData(pixels, 0, 0);
}

/** Solid ink geometry first; grain cannot be painted over by subsequent marks. */
export function dryFillPoints(mark, settings) {
  return mark.retrace
    ? prepareStroke({ ...mark, closed: true, width: 0.65 }, settings).map(
        (p) => [p.x, p.y],
      )
    : mark.points;
}

export function paintDryMarks(ctx, marks, options = {}) {
  const settings = {
    seed: SEED,
    tool: "carbon",
    width: 1,
    pressure: 1,
    grain: 1.15,
    wobble: 0.7,
    ...options,
  };

  ctx.fillStyle = "#000";

  for (const mark of marks) {
    ctx.globalCompositeOperation =
      mark.color === "paper" ? "destination-out" : "source-over";
    ctx.beginPath();

    if (mark.kind === "fill") {
      dryFillPoints(mark, settings).forEach(([x, y], i) =>
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y),
      );
      ctx.closePath();
      ctx.fill();
    } else {
      const points = prepareStroke({ ...mark, tool: settings.tool }, settings);

      const left = points.map((p) => [
        p.x + p.nx * p.r * p.left,
        p.y + p.ny * p.r * p.left,
      ]);

      const right = points
        .toReversed()
        .map((p) => [p.x - p.nx * p.r * p.right, p.y - p.ny * p.r * p.right]);

      [...left, ...right].forEach(([x, y], i) =>
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y),
      );
      ctx.closePath();
      ctx.fill();

      if (!mark.closed)
        {for (const p of [points[0], points.at(-1)]) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }}
    }
  }
}
