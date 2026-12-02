import { validateScene } from "./render-validation.js";
import { hash, noise1, field, clamp } from "./random.js";
import { resample } from "./geometry.js";
import { BRUSHES, DEFAULTS, PAPERS } from "./brushes.js";
import { traceNoise } from "./boil.js";
import { createInkTexture } from "./ink-texture.js";

function canvas(width, height) {
  const c =
    typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(width, height)
      : Object.assign(document.createElement("canvas"), { width, height });

  return c;
}

export function resolveSettings(input = {}) {
  const s = { ...DEFAULTS, ...input };

  if (!BRUSHES[s.tool]) {
    throw new Error(`Unknown tool: ${s.tool}`);
  }

  if (!(s.paper in PAPERS)) {
    throw new Error(`Unknown paper: ${s.paper}`);
  }

  for (const [key, min, max] of [
    ["width", 0.2, 4],
    ["pressure", 0.2, 2],
    ["grain", 0, 1.5],
    ["textureScale", 0.5, 6],
    ["wobble", 0, 2],
  ]) {
    if (!Number.isFinite(s[key])) {
      throw new Error(`${key} must be a finite number`);
    }

    s[key] = clamp(s[key], min, max);
  }

  s.seed = String(s.seed);

  return s;
}

export function prepareStroke(op, settings) {
  const brush = BRUSHES[op.tool || settings.tool];

  if (!brush) {
    throw new Error(`Unknown tool: ${op.tool}`);
  }

  const seed = hash(`${settings.seed}/${op.id}`);
  const width = (op.width ?? brush.width) * settings.width;
  const samples = resample(op.points, 0.72, op.closed);
  const length = samples.at(-1)?.s || 1;
  const retrace = op.retrace;
  const guideSeed = retrace?.guideSeed ?? seed;

  const registration = retrace
    ? [noise1(0, retrace.seed + 5), noise1(0, retrace.seed + 6)].map(
        (offset) => offset * 0.45 * retrace.amount,
      )
    : [0, 0];

  return samples.map((p, i) => {
    const prev = samples[Math.max(0, i - 1)],
      next = samples[Math.min(samples.length - 1, i + 1)];

    const angle = Math.atan2(next.y - prev.y, next.x - prev.x);

    const nx = -Math.sin(angle),
      ny = Math.cos(angle);

    const seam = op.closed
      ? Math.sqrt(Math.max(0, Math.sin(Math.PI * clamp(p.s / length, 0, 1))))
      : 1;

    const originalDrift =
      (noise1(p.s / 29, guideSeed) * 1.3 + noise1(p.s / 7.3, guideSeed + 1) * 0.34) *
      settings.wobble *
      seam;

    const penDrift = retrace
      ? (traceNoise(p.s, length, 37, retrace.seed, op.closed) * 1.75 +
          traceNoise(p.s, length, 8, retrace.seed + 1, op.closed) * 0.45) *
        (0.85 + settings.wobble * 0.5)
      : originalDrift;

    const drift = retrace
      ? originalDrift * (1 - retrace.amount) + penDrift * retrace.amount
      : originalDrift;

    const edgeNoise = (spacing, offset) => {
      const original = noise1(p.s / spacing, seed + offset);

      return retrace
        ? original +
            (noise1(p.s / spacing, retrace.seed + offset) - original) * Math.min(1, retrace.amount)
        : original;
    };

    const slow = 1 + noise1(p.s / 24, seed + 2) * brush.pressure;

    const ends = op.closed
      ? 1
      : 1 - brush.taper * (Math.exp(-p.s / 5) + Math.exp(-(length - p.s) / 7));

    const pressure = clamp(p.p * settings.pressure * (op.pressure ?? 1) * slow, 0.08, 2.5);
    const a = angle - Math.PI / 2 - brush.angle;
    const nib = Math.sqrt(Math.cos(a) ** 2 + (brush.aspect * Math.sin(a)) ** 2);

    const radius =
      op.uniform === true
        ? width * 0.5 * (0.36 + 0.64 * settings.pressure)
        : width * 0.5 * ends * (0.36 + 0.64 * pressure) * nib;

    const edge = brush.edge * settings.grain;

    return {
      x: p.x + nx * drift + registration[0],
      y: p.y + ny * drift + registration[1],
      nx,
      ny,
      r: Math.max(0.15, radius),
      left: 1 + edgeNoise(1.2, 3) * edge,
      right: 1 + edgeNoise(1.4, 4) * edge,
      pressure,
    };
  });
}

function polygon(ctx, points) {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.closePath();
  ctx.fill();
}

function markBounds(prepared, isFill, scale, target) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;

  for (const point of prepared) {
    const radius = isFill ? 2 : point.r * 1.4 + 2;
    x0 = Math.min(x0, point.x - radius);
    x1 = Math.max(x1, point.x + radius);
    y0 = Math.min(y0, point.y - radius);
    y1 = Math.max(y1, point.y + radius);
  }

  const x = Math.max(0, Math.floor(x0 * scale));
  const y = Math.max(0, Math.floor(y0 * scale));

  return {
    x,
    y,
    width: Math.min(target.width, Math.ceil(x1 * scale)) - x,
    height: Math.min(target.height, Math.ceil(y1 * scale)) - y,
    scale,
  };
}

function paintDot(ctx, point, radius) {
  ctx.beginPath();
  ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function paintFootprint(ctx, mark, prepared) {
  if (mark.kind === "fill") {
    polygon(
      ctx,
      prepared.map((point) => [point.x, point.y]),
    );

    return;
  }

  if (prepared.length === 1) {
    const point = prepared[0];
    paintDot(ctx, point, point.r);

    return;
  }

  const left = prepared.map((point) => [
    point.x + point.nx * point.r * point.left,
    point.y + point.ny * point.r * point.left,
  ]);

  const right = prepared
    .map((point) => [
      point.x - point.nx * point.r * point.right,
      point.y - point.ny * point.r * point.right,
    ])
    .reverse();

  polygon(ctx, [...left, ...right]);

  if (!mark.closed) {
    for (const point of [prepared[0], prepared.at(-1)]) {
      paintDot(ctx, point, point.r * 0.91);
    }
  }
}

function interiorCoverage(alpha, width, height, x, y, step) {
  if (x < step || x >= width - step || y < step || y >= height - step) {
    return 0;
  }

  return (
    Math.min(
      alpha[y * width + x - step],
      alpha[y * width + x + step],
      alpha[(y - step) * width + x],
      alpha[(y + step) * width + x],
    ) / 255
  );
}

function texturePixels(image, texture, bounds) {
  const { data } = image;
  const { width, height, scale } = bounds;
  const alpha = new Uint8Array(width * height);

  for (let index = 0; index < alpha.length; index++) {
    alpha[index] = data[index * 4 + 3];
  }

  const step = Math.max(1, Math.round(scale * 0.65));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4 + 3;

      if (!data[index]) {
        continue;
      }

      const px = (x + bounds.x) / scale;
      const py = (y + bounds.y) / scale;
      const inside = interiorCoverage(alpha, width, height, x, y, step);
      data[index] *= texture(px, py, inside);
    }
  }
}

function textureMark(ctx, mark, prepared, settings, brush, bounds) {
  const image = ctx.getImageData(0, 0, bounds.width, bounds.height);
  const first = prepared[0];
  const last = prepared.at(-1);

  const angle =
    mark.kind === "fill" || mark.closed
      ? brush.angle
      : Math.atan2(last.y - first.y, last.x - first.x);

  const texture = createInkTexture(settings, brush, { solid: mark.color === "accent", angle });
  texturePixels(image, texture, bounds);
  ctx.putImageData(image, 0, 0);
}

function markColor(mark, settings) {
  if (mark.color === "accent") {
    return settings.accent;
  }

  if (mark.color === "paper") {
    return "#000";
  }

  return mark.color || settings.ink;
}

function renderMark(ctx, scratch, mark, settings, scale) {
  const brush = BRUSHES[mark.tool || settings.tool];

  if (!brush) {
    throw new Error(`Unknown tool: ${mark.tool}`);
  }

  const isFill = mark.kind === "fill";
  const prepared = prepareStroke(isFill ? { ...mark, closed: true, width: 0.65 } : mark, settings);

  if (!prepared.length) {
    return 0;
  }

  const bounds = markBounds(prepared, isFill, scale, ctx.canvas);

  if (bounds.width <= 0 || bounds.height <= 0) {
    return 0;
  }

  scratch.width = bounds.width;
  scratch.height = bounds.height;
  const mask = scratch.getContext("2d", { willReadFrequently: true });
  mask.setTransform(scale, 0, 0, scale, -bounds.x, -bounds.y);
  mask.fillStyle = markColor(mark, settings);
  paintFootprint(mask, mark, prepared);

  if (mark.color !== "paper") {
    textureMark(mask, mark, prepared, settings, brush, bounds);
  }

  ctx.globalCompositeOperation = mark.color === "paper" ? "destination-out" : "source-over";
  ctx.drawImage(scratch, bounds.x, bounds.y);

  return 1;
}

function paintPaper(ctx, settings, scale) {
  if (!PAPERS[settings.paper]) {
    return;
  }

  const { width, height } = ctx.canvas;
  ctx.fillStyle = PAPERS[settings.paper];
  ctx.fillRect(0, 0, width, height);
  const sheet = ctx.getImageData(0, 0, width, height);
  const { data } = sheet;
  const seed = hash(`${settings.seed}/paper`);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;

      const grain =
        (field(Math.floor((x / scale) * 1.5), Math.floor((y / scale) * 1.5), seed + 7) - 0.5) * 3.8;

      data[index] += grain;
      data[index + 1] += grain;
      data[index + 2] += grain;
    }
  }

  ctx.putImageData(sheet, 0, 0);
}

export function render(target, scene, options = {}) {
  const start = performance.now();
  const settings = resolveSettings(options);
  const scale = clamp(options.scale ?? 1.5, 0.5, 4);
  const { width, height } = validateScene(scene, scale);
  target.width = width;
  target.height = height;
  const out = target.getContext("2d");
  const ink = canvas(width, height);
  const ctx = ink.getContext("2d");
  const scratch = canvas(1, 1);
  let deposits = 0;

  for (const mark of scene.marks) {
    deposits += renderMark(ctx, scratch, mark, settings, scale);
  }

  paintPaper(out, settings, scale);
  out.drawImage(ink, 0, 0);

  return {
    marks: deposits,
    width,
    height,
    ms: performance.now() - start,
    seed: settings.seed,
  };
}
