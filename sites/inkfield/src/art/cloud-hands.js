import { pathContours } from "../engine/svg-path.js";
import { transform } from "../engine/geometry.js";

export function placedPoint(placement, point) {
  return transform([point], placement)[0];
}

function inside(point, polygon) {
  let result = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];

    if (
      a[1] > point[1] !== b[1] > point[1] &&
      point[0] < ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0]
    ) {
      result = !result;
    }
  }

  return result;
}

export function arm(d, id, start, c1, c2, end, width = 8) {
  const curve = pathContours(`M${start} C${c1} ${c2} ${end}`, 0.35)[0].points;
  const body = d.marks.find((mark) => mark.id.endsWith("cloud/body/paper/0"));
  const polygon = body?.points.map(([x, y]) => [x / 3, y / 3]);

  const exit = polygon
    ? curve.findIndex((point) => !inside(point, polygon))
    : 0;

  const points = curve.slice(Math.max(0, exit - 1));

  const edge = (offset) =>
    points.map(([x, y], index) => {
      const before = points[Math.max(0, index - 1)];
      const after = points[Math.min(points.length - 1, index + 1)];
      const angle = Math.atan2(after[1] - before[1], after[0] - before[0]);

      return [x - Math.sin(angle) * offset, y + Math.cos(angle) * offset];
    });

  const outline = [...edge(-width / 2), ...edge(width / 2).reverse()];
  d.add(`${id}/paper`, outline, "fill", "paper", true);
  d.add(`${id}/upper-edge`, edge(-width / 2), "stroke");
  d.add(`${id}/lower-edge`, edge(width / 2), "stroke");
  d.add(
    `${id}/under`,
    [...edge(width * 0.16), ...edge(width / 2).reverse()],
    "fill",
    "#000000",
    true,
  );
}

export function cuff(d, id, center, from, width = 13) {
  const angle =
    Math.atan2(center[1] - from[1], center[0] - from[0]) - Math.PI / 2;

  d.group(
    { x: center[0], y: center[1], rotation: angle, scale: width / 13 },
    (c) => {
      c.shape(`${id}/cuff`, "M-6 -3 C-3 -5 3 -5 6 -3 L6 2 C3 4 -3 4 -6 2 Z");
      c.ink(`${id}/cuff-under`, "M-6 0 C-2 2 3 2 6 0 L6 2 C3 4 -3 4 -6 2 Z");
    },
  );
}

function mirror(d, side, draw) {
  const start = d.marks.length;
  draw();

  if (side === "right") {
    for (const mark of d.marks.slice(start)) {
      mark.points = mark.points.map(([x, y]) => [84 * 3 - x, y]);
    }
  }
}

export function gripBack(d, side) {
  mirror(d, side, () => {
    d.shape(
      `hand/${side}/palm`,
      "M-9 35 C-14 30 -12 24 -7 23 L4 24 C10 25 13 32 12 41 L7 51 C4 56 -1 58 -7 56 L-14 49 C-17 44 -14 38 -9 35 Z",
    );
    d.ink(
      `hand/${side}/palm-under`,
      "M-14 44 C-10 51 -4 53 3 51 L7 51 C4 56 -1 58 -7 56 L-14 49 Z",
    );
    d.path(`hand/${side}/knuckles`, "M-10 36 L-3 38 M-12 43 L-4 45");
  });
}

export function gripThumb(d, side) {
  mirror(d, side, () => {
    d.shape(
      `hand/${side}/thumb`,
      "M-1 31 C3 27 8 28 10 32 L15 42 C17 46 14 49 11 47 L3 39 L-1 40",
    );
    d.path(`hand/${side}/thumb-joint`, "M4 35 L7 38");
  });
}

export function supportBack(d) {
  d.shape(
    "hand/support/palm",
    "M17 68 C19 62 24 61 28 65 L33 66 L58 63 C63 63 64 68 59 71 L47 74 C40 78 31 79 25 77 L18 73 Z",
  );
  d.ink(
    "hand/support/under",
    "M18 70 C28 77 43 72 56 70 L59 71 L47 74 C40 78 31 79 25 77 L18 73 Z",
  );
  d.path("hand/support/folds", "M46 69 L55 68 M39 73 L48 72");
}

export function supportThumb(d) {
  d.shape(
    "hand/support/thumb",
    "M21 65 C18 60 18 54 23 53 C27 52 28 56 30 59 L35 62 L30 69",
  );
}

export function pressedPalm(d, id, reflect = false) {
  const start = d.marks.length;
  d.shape(
    `${id}/palm`,
    "M7 21 C0 19 -4 13 -4 6 L-10 -1 C-14 -6 -10 -10 -6 -7 L1 0 L-1 -15 C-1 -21 3 -23 7 -20 C10 -24 14 -23 17 -20 C21 -22 24 -18 24 -13 L25 4 C26 13 19 22 12 23 Z",
  );
  d.path(`${id}/finger-folds`, "M7 -17 L8 -4 M16 -17 L17 -4");
  d.path(`${id}/thumb-fold`, "M1 0 C7 1 11 7 8 12");
  d.ink(`${id}/under`, "M-4 6 C0 16 8 18 17 18 L12 23 C7 23 0 19 -4 13 Z");

  if (reflect) {
    for (const mark of d.marks.slice(start)) {
      mark.points = mark.points.map(([x, y]) => [-x, y]);
    }
  }
}

export function looseFist(d, id) {
  d.shape(
    `${id}/palm`,
    "M-5 -10 C-10 -7 -10 0 -7 6 L-3 11 C1 14 8 12 11 7 L13 -2 C14 -8 9 -12 4 -10 C0 -13 -3 -12 -5 -10 Z",
  );
  d.path(`${id}/thumb`, "M-6 -4 C-1 -7 5 -2 4 2 L0 5");
  d.path(`${id}/fold`, "M8 1 L7 6");
  d.ink(`${id}/under`, "M-7 6 C-1 10 6 7 11 5 L11 7 C8 12 1 14 -3 11 Z");
}

export function pressingFinger(d) {
  d.shape(
    "hand/play/palm",
    "M42 -4 L34 -3 C29 -1 20 -2 18 -7 L10 -7 L2 1 C-2 4 -5 0 -2 -3 L7 -13 L20 -17 C24 -23 33 -21 36 -15 L42 -13 Z",
  );
  d.path("hand/play/folds", "M22 -7 L24 -13 M29 -5 L31 -11");
  d.ink(
    "hand/play/under",
    "M18 -7 C23 -3 30 -5 35 -7 L42 -7 L42 -4 L35 -4 C30 -1 20 -2 18 -7 Z",
  );
}
