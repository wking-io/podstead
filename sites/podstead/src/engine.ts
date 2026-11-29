export type Effect = {
  region: "both" | "left" | "right" | "whole";
  reach: number;
  falloff: number;
  stretch: number;
  ripple: number;
  frequency: number;
  phase: number;
  echoes: number;
  height: number;
};

export type Mask = { width: number; height: number; alpha: Uint8ClampedArray };

export type Palette = { ink: string; paper: string; transparent: boolean };

export const presets = {
  Elastic: {
    region: "both",
    reach: 22,
    falloff: 2,
    stretch: 60,
    ripple: 6,
    frequency: 22,
    phase: 15,
    echoes: 28,
    height: 26,
  },
  Liquid: {
    region: "both",
    reach: 22,
    falloff: 2,
    stretch: 30,
    ripple: 65,
    frequency: 10,
    phase: 100,
    echoes: 0,
    height: 30,
  },
  Echo: {
    region: "both",
    reach: 22,
    falloff: 2,
    stretch: 88,
    ripple: 8,
    frequency: 28,
    phase: 210,
    echoes: 64,
    height: 26,
  },
  Clean: {
    region: "both",
    reach: 22,
    falloff: 2,
    stretch: 0,
    ripple: 0,
    frequency: 22,
    phase: 0,
    echoes: 0,
    height: 24,
  },
} satisfies Record<string, Effect>;

/** Compact raised-cosine window: exactly zero beyond reach, with a zero slope
 * at both ends of the transition. Distance and reach are fractions of word width.
 * Exterior pixels retain full influence so folds can form outside the letter. */
export function endWeight(distance: number, reach: number, falloff: number) {
  if (distance >= reach || reach <= 0) {
    return 0;
  }

  if (distance <= 0) {
    return 1;
  }

  return (0.5 + 0.5 * Math.cos((Math.PI * distance) / reach)) ** falloff;
}

function context(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  if (!ctx) {
    throw new Error("Your browser could not open the artwork canvas. Try reloading.");
  }

  return ctx;
}

export async function loadWordmark(): Promise<Mask> {
  const image = new Image();
  image.src = "/podstead-source.jpg";
  await image.decode();
  const canvas = document.createElement("canvas");
  // Crop the supplied word, excluding the small mark above it.
  canvas.width = 978;
  canvas.height = 144;
  const ctx = context(canvas);
  ctx.drawImage(image, 36, 81, 978, 144, 0, 0, 978, 144);
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const alpha = new Uint8ClampedArray(canvas.width * canvas.height);

  for (let i = 0; i < alpha.length; i++) {
    // The red channel separates black lettering from the orange background.
    // Clamp JPEG noise at both ends while retaining antialiased edges.
    alpha[i] = Math.max(0, Math.min(255, ((194 - rgba[i * 4]) / 174) * 255));
  }

  return { width: canvas.width, height: canvas.height, alpha };
}

export function textMask(text: string, font: string, tracking: number): Mask {
  const canvas = document.createElement("canvas");
  const ctx = context(canvas);
  const size = 240;
  ctx.font = `900 ${size}px ${font}`;
  const letters = Array.from(text);
  const advances = letters.map((letter) => ctx.measureText(letter).width);
  const gap = (tracking * size) / 100;
  const metrics = ctx.measureText(text);
  const asc = Math.ceil(metrics.actualBoundingBoxAscent || size * 0.8);
  const desc = Math.ceil(metrics.actualBoundingBoxDescent || 0);

  const width = Math.ceil(
    advances.reduce((a, b) => a + b, 0) + Math.max(0, letters.length - 1) * gap + 32,
  );

  // Keep a long word bounded on mobile and in exports.
  const scale = Math.min(1, 3200 / Math.max(1, width));
  canvas.width = Math.max(1, Math.ceil(width * scale));
  canvas.height = Math.ceil((asc + desc + 16) * scale);
  ctx.scale(scale, scale);
  ctx.font = `900 ${size}px ${font}`;
  ctx.fillStyle = "white";
  let x = 16;
  letters.forEach((letter, i) => {
    ctx.fillText(letter, x, asc + 8);
    x += advances[i] + gap;
  });
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const alpha = new Uint8ClampedArray(canvas.width * canvas.height);

  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = pixels[i * 4 + 3];
  }

  return { width: canvas.width, height: canvas.height, alpha };
}

function rgb(hex: string) {
  return [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
}

function sample(mask: Mask, x: number, y: number) {
  if (x < 0 || y < 0 || x >= mask.width - 1 || y >= mask.height - 1) {
    return 0;
  }

  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const dx = x - ix;
  const dy = y - iy;
  const i = iy * mask.width + ix;
  const a = mask.alpha;

  return (
    (a[i] * (1 - dx) + a[i + 1] * dx) * (1 - dy) +
    (a[i + mask.width] * (1 - dx) + a[i + mask.width + 1] * dx) * dy
  );
}

function sampleWordmark(mask: Mask | null, x: number, y: number) {
  return mask ? sample(mask, x * mask.width, y * mask.height) / 255 : 0;
}

function columnGeometry(
  effect: Effect,
  local: number,
  drawingWidth: number,
  drawingHeight: number,
  frequency: number,
  phase: number,
) {
  const ripple = effect.ripple / 100;

  const rightEnd =
    effect.region === "right" || (effect.region === "both" && local > drawingWidth / 2);

  const distance = rightEnd ? drawingWidth - local : local;

  const weight =
    effect.region === "whole"
      ? 1
      : endWeight(distance / drawingWidth, effect.reach / 100, effect.falloff);

  const direction = effect.region === "whole" ? 1 : rightEnd ? -1 : 1;
  // Measure phase inward from each end to mirror the deformation mathematically.
  const angle = (effect.region === "whole" ? local : distance) * frequency + phase;
  const wave = Math.sin(angle);
  const verticalScale = 1 + weight * ripple * 0.75 * Math.cos(angle);
  const shift = weight * ripple * drawingHeight * 0.12 * Math.sin(angle * 0.5 + phase);

  return { direction, weight, angle, wave, verticalScale, shift };
}

/** Inverse sampling folds columns into oval echoes without tearing the contours. */
export function render(
  canvas: HTMLCanvasElement,
  mask: Mask | null,
  effect: Effect,
  palette: Palette,
  width = 1200,
  preview = true,
) {
  const height = Math.round(width * 0.5);
  canvas.width = width;
  canvas.height = height;
  const ctx = context(canvas);
  const image = ctx.createImageData(width, height);
  const out = image.data;
  const ink = rgb(palette.ink);
  const paper = rgb(palette.paper);
  const scale = width / 1200;
  // Fixed layout is essential: adjusting the ends must never rescale the center.
  const drawingWidth = 950 * scale;
  const drawingHeight = (effect.height / 100) * height;
  const left = (width - drawingWidth) / 2;
  const phase = (effect.phase * Math.PI) / 180;
  const period = drawingWidth / effect.frequency;
  const frequency = (Math.PI * 2) / period;
  const strength = effect.stretch / 100;
  const amplitude = strength * period * 0.95;
  const echoAmplitude = (effect.echoes / 100) * period * 0.38;

  const displacementLimit = Math.min(
    1,
    ((width - drawingWidth) * 0.4) / Math.max(1, amplitude + echoAmplitude),
  );

  for (let x = 0; x < width; x++) {
    const local = x - left;

    const { direction, weight, angle, wave, verticalScale, shift } = columnGeometry(
      effect,
      local,
      drawingWidth,
      drawingHeight,
      frequency,
      phase,
    );

    for (let y = 0; y < height; y++) {
      const v = (y - height / 2 - shift) / (drawingHeight * verticalScale);
      const envelope = Math.sqrt(Math.max(0, 1 - (v * 2) ** 2));

      const foldedX =
        local +
        direction *
          weight *
          displacementLimit *
          (amplitude * wave + echoAmplitude * Math.sin(angle * 2)) *
          envelope;

      const alpha = sampleWordmark(mask, foldedX / drawingWidth, v + 0.5);
      const i = (y * width + x) * 4;

      if (palette.transparent && !preview) {
        out[i] = ink[0];
        out[i + 1] = ink[1];
        out[i + 2] = ink[2];
        out[i + 3] = alpha * 255;
      } else {
        // The checkerboard is artwork preview content, never an interface color.
        const checker = (Math.floor(x / (16 * scale)) + Math.floor(y / (16 * scale))) % 2 ? 75 : 61;

        for (let c = 0; c < 3; c++) {
          out[i + c] = ink[c] * alpha + (palette.transparent ? checker : paper[c]) * (1 - alpha);
        }

        out[i + 3] = 255;
      }
    }
  }

  ctx.putImageData(image, 0, 0);
}

export async function encodePng(mask: Mask, effect: Effect, palette: Palette, width: number) {
  const canvas = document.createElement("canvas");
  render(canvas, mask, effect, palette, width, false);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("Could not export the artwork. Try a smaller size.")),
      "image/png",
    );
  });
}

export async function exportPng(
  mask: Mask,
  effect: Effect,
  palette: Palette,
  width: number,
  name: string,
) {
  const blob = await encodePng(mask, effect, palette, width);

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = `${
    name
      .toLowerCase()
      .replaceAll(/[^a-z0-9-]+/g, "-")
      .slice(0, 40) || "type"
  }-elastic.png`;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
