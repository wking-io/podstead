import { hash, noise1, noise2, field, clamp } from "./random.js";
import { resample } from "./geometry.js";
import { BRUSHES, DEFAULTS, PAPERS } from "./brushes.js";
import { traceNoise } from "./boil.js";

function canvas(width, height) {
  const c =
    typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(width, height)
      : Object.assign(document.createElement("canvas"), { width, height });

  return c;
}

export function resolveSettings(input = {}) {
  const s = { ...DEFAULTS, ...input };

  if (!BRUSHES[s.tool]) {throw new Error(`Unknown tool: ${s.tool}`);}

  if (!(s.paper in PAPERS)) {throw new Error(`Unknown paper: ${s.paper}`);}

  for (const [key, min, max] of [
    ["width", 0.2, 4],
    ["pressure", 0.2, 2],
    ["grain", 0, 1.5],
    ["textureScale", 0.5, 6],
    ["wobble", 0, 2],
  ]) {
    if (!Number.isFinite(s[key]))
      {throw new Error(`${key} must be a finite number`);}

    s[key] = clamp(s[key], min, max);
  }

  s.seed = String(s.seed);

  return s;
}

/** A stroke's gesture is keyed by its identity, never by its position in a list. */
export function prepareStroke(op, settings) {
  const brush = BRUSHES[op.tool || settings.tool];

  if (!brush) {throw new Error(`Unknown tool: ${op.tool}`);}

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

    // Low-frequency hand drift, independent of how the source curve is sampled.
    const seam = op.closed
      ? Math.sqrt(Math.max(0, Math.sin(Math.PI * clamp(p.s / length, 0, 1))))
      : 1;

    const originalDrift =
      (noise1(p.s / 29, guideSeed) * 1.3 +
        noise1(p.s / 7.3, guideSeed + 1) * 0.34) *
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
            (noise1(p.s / spacing, retrace.seed + offset) - original) *
              Math.min(1, retrace.amount)
        : original;
    };

    const slow = 1 + noise1(p.s / 24, seed + 2) * brush.pressure;

    const ends = op.closed
      ? 1
      : 1 - brush.taper * (Math.exp(-p.s / 5) + Math.exp(-(length - p.s) / 7));

    const pressure = clamp(
      p.p * settings.pressure * (op.pressure ?? 1) * slow,
      0.08,
      2.5,
    );

    const a = angle - Math.PI / 2 - brush.angle;
    const nib = Math.sqrt(Math.cos(a) ** 2 + (brush.aspect * Math.sin(a)) ** 2);

    // A single pen weight retains dry edges and drift, without pressure swells or taper.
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
  points.forEach((p, i) =>
    i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]),
  );
  ctx.closePath();
  ctx.fill();
}

/** Render plain scene data to a real raster canvas. No fonts, SVGs, or textures loaded. */
export function render(target, scene, options = {}) {
  const start = performance.now(),
    settings = resolveSettings(options);

  const scale = clamp(options.scale ?? 1.5, 0.5, 4);

  if (!Number.isFinite(scale)) {throw new Error("Scale must be finite");}

  if (
    !Number.isFinite(scene.width) ||
    !Number.isFinite(scene.height) ||
    scene.width <= 0 ||
    scene.height <= 0 ||
    scene.width > 4096 ||
    scene.height > 4096
  )
    {throw new Error("Scene dimensions must be between 0 and 4096");}

  const w = Math.round(scene.width * scale),
    h = Math.round(scene.height * scale);

  if (w * h > 20_000_000)
    {throw new Error("Render exceeds the 20 megapixel limit");}

  const ids = new Set();

  for (const op of scene.marks) {
    if (
      op.retrace !== undefined &&
      (!Number.isInteger(op.retrace.seed) ||
        op.retrace.seed < 0 ||
        op.retrace.seed > 0xff_ff_ff_ff ||
        !Number.isInteger(op.retrace.guideSeed) ||
        op.retrace.guideSeed < 0 ||
        op.retrace.guideSeed > 0xff_ff_ff_ff ||
        !Number.isFinite(op.retrace.amount) ||
        op.retrace.amount < 0 ||
        op.retrace.amount > 2.5)
    )
      {throw new Error(`Invalid pen tracing: ${op.id}`);}

    if (typeof op.id !== "string" || !op.id || ids.has(op.id))
      {throw new Error("Every mark needs a unique, non-empty id");}

    ids.add(op.id);

    if (!["stroke", "fill"].includes(op.kind))
      {throw new Error(`Unknown mark kind: ${op.kind}`);}

    if (
      !Array.isArray(op.points) ||
      op.points.length < 1 ||
      op.points.some(
        (p) => !Array.isArray(p) || p.length < 2 || !p.every(Number.isFinite),
      )
    )
      {throw new Error(`Invalid points: ${op.id}`);}

    if (
      op.width !== undefined &&
      (!Number.isFinite(op.width) || op.width <= 0 || op.width > 200)
    )
      {throw new Error(`Invalid width: ${op.id}`);}

    if (
      op.pressure !== undefined &&
      (!Number.isFinite(op.pressure) || op.pressure <= 0 || op.pressure > 4)
    )
      {throw new Error(`Invalid pressure: ${op.id}`);}
  }

  target.width = w;
  target.height = h;

  const out = target.getContext("2d"),
    ink = canvas(w, h),
    ctx = ink.getContext("2d");

  const scratch = canvas(1, 1);
  const paperSeed = hash(`${settings.seed}/paper`);
  let deposits = 0;

  for (const op of scene.marks) {
    const brush = BRUSHES[op.tool || settings.tool];

    if (!brush) {throw new Error(`Unknown tool: ${op.tool}`);}

    const isFill = op.kind === "fill",
      isErase = op.color === "paper";

    const prepared = prepareStroke(
      isFill ? { ...op, closed: true, width: 0.65 } : op,
      settings,
    );

    if (!prepared.length) {continue;}

    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;

    for (const p of prepared) {
      const r = isFill ? 2 : p.r * 1.4 + 2;
      x0 = Math.min(x0, p.x - r);
      x1 = Math.max(x1, p.x + r);
      y0 = Math.min(y0, p.y - r);
      y1 = Math.max(y1, p.y + r);
    }

    const bx = Math.max(0, Math.floor(x0 * scale)),
      by = Math.max(0, Math.floor(y0 * scale));

    const bw = Math.min(w, Math.ceil(x1 * scale)) - bx,
      bh = Math.min(h, Math.ceil(y1 * scale)) - by;

    if (bw <= 0 || bh <= 0) {continue;}

    scratch.width = bw;
    scratch.height = bh;
    const m = scratch.getContext("2d", { willReadFrequently: true });
    m.setTransform(scale, 0, 0, scale, -bx, -by);
    m.fillStyle =
      op.color === "accent"
        ? settings.accent
        : isErase
          ? "#000"
          : op.color || settings.ink;

    if (isFill)
      {polygon(
        m,
        prepared.map((p) => [p.x, p.y]),
      );}
    else if (prepared.length === 1) {
      const p = prepared[0];
      m.beginPath();
      m.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      m.fill();
    } else {
      const left = prepared.map((p) => [
        p.x + p.nx * p.r * p.left,
        p.y + p.ny * p.r * p.left,
      ]);

      const right = prepared
        .map((p) => [p.x - p.nx * p.r * p.right, p.y - p.ny * p.r * p.right])
        .reverse();

      polygon(m, [...left, ...right]);

      if (!op.closed)
        {for (const p of [prepared[0], prepared.at(-1)]) {
          m.beginPath();
          m.arc(p.x, p.y, p.r * 0.91, 0, Math.PI * 2);
          m.fill();
        }}
    }

    if (!isErase) {
      const image = m.getImageData(0, 0, bw, bh),
        data = image.data;

      const alpha = new Uint8Array(bw * bh);

      for (let i = 0; i < alpha.length; i++) {alpha[i] = data[i * 4 + 3];}

      const edgeStep = Math.max(1, Math.round(scale * 0.65));

      const tooth =
        (brush.tooth * settings.grain) / (0.55 + settings.pressure * 0.45);

      const solid = op.color === "accent";

      const first = prepared[0],
        last = prepared.at(-1);

      const dragAngle =
        isFill || op.closed
          ? brush.angle
          : Math.atan2(last.y - first.y, last.x - first.x);

      const dragCos = Math.cos(dragAngle),
        dragSin = Math.sin(dragAngle);

      // Paper lives in page coordinates. Adjacent marks encounter the same fibers.
      // Overdraw deposits more pigment in valleys instead of cutting new random holes.
      for (let y = 0; y < bh; y++)
        {for (let x = 0; x < bw; x++) {
          const i = (y * bw + x) * 4 + 3;

          if (!data[i]) {continue;}
          const px = (x + bx) / scale,
            py = (y + by) / scale;

          const fine = field(
            Math.floor((px * 2.15) / settings.textureScale),
            Math.floor((py * 2.15) / settings.textureScale),
            paperSeed,
          );

          const fiber = noise2(
            (px * 0.72) / settings.textureScale,
            (py * 1.8) / settings.textureScale,
            paperSeed + 1,
          );

          const ridge = fine * 0.73 + fiber * 0.27;

          const inside =
            x >= edgeStep &&
            x < bw - edgeStep &&
            y >= edgeStep &&
            y < bh - edgeStep
              ? Math.min(
                  alpha[y * bw + x - edgeStep],
                  alpha[y * bw + x + edgeStep],
                  alpha[(y - edgeStep) * bw + x],
                  alpha[(y + edgeStep) * bw + x],
                ) / 255
              : 0;

          const contact =
            0.55 + noise2(px * 0.055, py * 0.075, paperSeed + 3) * 0.9;

          // The lightly loaded edge breaks before the center of the deposit does.
          const dry =
            (tooth * contact + (1 - inside) * 0.12 * settings.grain) *
            (solid ? 0.65 : 1);

          const coverage = ridge < dry ? 0.04 + (ridge / dry) * 0.18 : 1;

          const drag =
            1 -
            brush.drag *
              settings.grain *
              noise2(
                (px * dragCos + py * dragSin) * 0.08,
                (-px * dragSin + py * dragCos) * 1.1,
                paperSeed + 2,
              );

          data[i] *= coverage * drag * (solid ? 1 : brush.opacity);
        }}

      m.putImageData(image, 0, 0);
    }

    ctx.globalCompositeOperation = isErase ? "destination-out" : "source-over";
    ctx.drawImage(scratch, bx, by);
    deposits++;
  }

  if (PAPERS[settings.paper]) {
    out.fillStyle = PAPERS[settings.paper];
    out.fillRect(0, 0, w, h);

    const sheet = out.getImageData(0, 0, w, h),
      d = sheet.data;

    for (let y = 0; y < h; y++)
      {for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;

        const v =
          (field(
            Math.floor((x / scale) * 1.5),
            Math.floor((y / scale) * 1.5),
            paperSeed + 7,
          ) -
            0.5) *
          3.8;

        d[i] += v;
        d[i + 1] += v;
        d[i + 2] += v;
      }}

    out.putImageData(sheet, 0, 0);
  }

  out.drawImage(ink, 0, 0);

  return {
    marks: deposits,
    width: w,
    height: h,
    ms: performance.now() - start,
    seed: settings.seed,
  };
}
