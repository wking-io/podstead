/** All randomness is local. Adding a stroke cannot change existing strokes. */
export function hash(value) {
  const s = String(value);
  let h = 2_166_136_261;

  for (let i = 0; i < s.length; i++)
    {h = Math.imul(h ^ s.charCodeAt(i), 16_777_619);}

  return h >>> 0;
}

export function random(seed) {
  let a = typeof seed === "number" ? seed >>> 0 : hash(seed);

  return () => {
    a += 0x6d_2b_79_f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function field(x, y, seed) {
  let h = Math.imul(x | 0, 374_761_393) ^ Math.imul(y | 0, 668_265_263) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177);

  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_295;
}

const smooth = (t) => t * t * (3 - 2 * t);

export function noise1(x, seed) {
  const i = Math.floor(x),
    t = smooth(x - i);

  return (field(i, 0, seed) * (1 - t) + field(i + 1, 0, seed) * t) * 2 - 1;
}

export function noise2(x, y, seed) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    a = smooth(x - ix),
    b = smooth(y - iy);

  return (
    (field(ix, iy, seed) * (1 - a) + field(ix + 1, iy, seed) * a) * (1 - b) +
    (field(ix, iy + 1, seed) * (1 - a) + field(ix + 1, iy + 1, seed) * a) * b
  );
}

export const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
