import { prepareStroke, resolveSettings } from "./renderer.js";
import { createInkTexture } from "./ink-texture.js";
import { BRUSHES } from "./brushes.js";

const SEED = "AGENT-HEAD-041";

export function paintDryTexture(
  canvas,
  { scale, grain = 1.15, textureScale = 1, seed: paperSeed = SEED, pressure = 1 },
) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const { width, height } = canvas;
  const pixels = ctx.createImageData(width, height);

  const texture = createInkTexture(
    resolveSettings({ seed: paperSeed, grain, textureScale, pressure }),
    BRUSHES.wax,
  );

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      pixels.data[(y * width + x) * 4 + 3] = 255 * texture(x / scale, y / scale);
    }
  }

  ctx.putImageData(pixels, 0, 0);
}

export function dryFillPoints(mark, settings) {
  return mark.retrace
    ? prepareStroke({ ...mark, closed: true, width: 0.65 }, settings).map((p) => [p.x, p.y])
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
    ctx.globalCompositeOperation = mark.color === "paper" ? "destination-out" : "source-over";
    ctx.beginPath();

    if (mark.kind === "fill") {
      dryFillPoints(mark, settings).forEach(([x, y], i) =>
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y),
      );
      ctx.closePath();
      ctx.fill();
    } else {
      const points = prepareStroke({ ...mark, tool: settings.tool }, settings);

      const left = points.map((p) => [p.x + p.nx * p.r * p.left, p.y + p.ny * p.r * p.left]);

      const right = points
        .toReversed()
        .map((p) => [p.x - p.nx * p.r * p.right, p.y - p.ny * p.r * p.right]);

      [...left, ...right].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();

      if (!mark.closed) {
        for (const p of [points[0], points.at(-1)]) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
}
