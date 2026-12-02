import { pathContours } from "../engine/svg-path.js";
import { hash, noise1 } from "../engine/random.js";

const DESIGNS = [
  {
    id: "dots",
    number: "01",
    name: "Little ovals",
    note: "Simple, quiet, and friendly.",
    cuts: [
      "M-24 -4 C-30 -5 -33 1 -33 10 C-34 20 -30 27 -24 27 C-17 27 -16 18 -16 10 C-16 1 -18 -3 -24 -4 Z",
      "M23 -3 C17 -4 14 3 14 11 C14 21 17 26 23 26 C30 26 31 18 30 10 C30 2 28 -3 23 -3 Z",
    ],
  },
  {
    id: "beans",
    number: "02",
    name: "Big pupils",
    note: "Wide-eyed, with a loose cartoon shape.",
    cuts: [
      "M-24 -13 C-37 -12 -43 1 -41 17 C-39 32 -30 39 -19 35 C-8 31 -7 19 -9 5 C-11 -8 -16 -15 -24 -13 Z",
      "M24 -10 C12 -11 6 1 8 16 C9 31 17 38 28 34 C40 30 43 14 39 2 C36 -7 31 -11 24 -10 Z",
    ],
    ink: [
      "M-19 1 C-25 0 -28 6 -27 15 C-26 22 -23 25 -19 23 C-14 21 -13 11 -15 5 C-16 2 -17 1 -19 1 Z",
      "M29 3 C24 1 20 7 21 15 C21 22 24 25 28 24 C33 23 35 15 33 9 C33 5 31 3 29 3 Z",
    ],
  },
  {
    id: "sleepy",
    number: "03",
    name: "Half asleep",
    note: "Low lids and an unimpressed stare.",
    cuts: [
      "M-43 3 C-32 5 -19 8 -7 9 C-8 25 -14 33 -25 32 C-37 31 -42 20 -43 3 Z",
      "M6 9 C18 9 32 6 43 4 C43 19 39 30 27 32 C14 34 8 24 6 9 Z",
    ],
    ink: [
      "M-29 6 L-18 8 C-16 16 -19 23 -23 23 C-28 22 -29 15 -29 6 Z",
      "M22 8 L32 6 C33 15 31 24 26 24 C22 23 21 17 22 8 Z",
    ],
  },
  {
    id: "pixels",
    number: "04",
    name: "CRT blocks",
    note: "Stepped edges, like an old display.",
    cuts: [
      "M-35 -4 L-17 -3 L-17 3 L-11 3 L-12 24 L-18 24 L-18 30 L-37 29 L-37 23 L-43 23 L-42 2 L-35 2 Z",
      "M18 -3 L35 -4 L35 2 L42 2 L42 22 L36 22 L36 29 L17 30 L17 24 L11 24 L11 3 L18 3 Z",
    ],
  },
  {
    id: "happy",
    number: "05",
    name: "Happy arcs",
    note: "Two open arches, with very few marks.",
    strokes: [
      "M-42 21 C-38 7 -33 0 -26 1 C-18 1 -13 9 -9 20",
      "M9 20 C13 7 19 0 26 1 C34 2 39 11 42 22",
    ],
  },
  {
    id: "lenses",
    number: "06",
    name: "Camera lenses",
    note: "Round rims and dark centers.",
    cuts: [
      "M-25 -10 C-37 -9 -44 1 -43 14 C-42 27 -33 35 -21 33 C-8 31 -3 20 -6 7 C-8 -4 -15 -11 -25 -10 Z",
      "M24 -9 C12 -8 6 2 7 14 C8 28 17 34 29 32 C41 30 46 19 43 7 C40 -4 34 -10 24 -9 Z",
    ],
    ink: [
      "M-24 -3 C-32 -3 -37 4 -36 14 C-35 23 -29 28 -21 26 C-12 24 -10 17 -12 8 C-14 1 -18 -4 -24 -3 Z",
      "M25 -2 C17 -2 12 5 14 14 C14 23 20 27 28 26 C36 25 39 18 37 10 C35 1 31 -3 25 -2 Z",
    ],
  },
  {
    id: "curious",
    number: "07",
    name: "Off-kilter",
    note: "One big eye and one small eye.",
    cuts: [
      "M-20 -15 C-36 -17 -46 -4 -44 14 C-43 32 -31 41 -18 37 C-3 34 3 18 -1 3 C-4 -10 -11 -16 -20 -15 Z",
      "M30 5 C24 5 20 11 21 18 C21 27 25 31 31 29 C38 27 40 20 37 13 C36 8 33 5 30 5 Z",
    ],
    ink: [
      "M-16 1 C-22 -1 -27 6 -26 15 C-25 23 -21 27 -16 26 C-9 24 -7 14 -9 8 C-11 3 -13 1 -16 1 Z",
    ],
  },
  {
    id: "focused",
    family: "focused",
    number: "08",
    name: "Focused",
    note: "Angular lids and a determined look.",
    cuts: [
      "M-43 -4 C-31 0 -18 6 -7 9 L-11 27 C-23 30 -36 23 -41 16 Z",
      "M6 9 C19 5 31 -2 43 -4 L41 17 C34 26 23 29 11 26 Z",
    ],
    ink: [
      "M-25 4 L-17 7 L-17 19 C-20 24 -25 22 -25 17 Z",
      "M21 4 L29 1 L29 16 C28 23 22 24 21 18 Z",
    ],
  },
  {
    id: "focused-steady",
    family: "focused",
    number: "F1",
    name: "Steady",
    note: "Softer angle. Quiet determination.",
    cuts: [
      "M-42 1 C-31 3 -19 7 -8 9 L-10 25 C-19 31 -34 26 -40 18 Z",
      "M8 9 C20 6 32 2 42 0 L40 18 C34 27 20 30 11 25 Z",
    ],
    ink: [
      "M-27 3 L-17 6 L-17 18 C-18 25 -26 25 -27 18 Z",
      "M20 5 L30 2 L30 18 C29 24 21 25 20 18 Z",
    ],
  },
  {
    id: "focused-narrow",
    family: "focused",
    number: "F2",
    name: "Narrow",
    note: "Lower lids. A more intense squint.",
    cuts: [
      "M-43 2 C-31 5 -18 11 -7 13 L-11 24 C-23 25 -36 19 -41 14 Z",
      "M7 13 C19 10 32 4 43 1 L41 14 C34 20 22 26 11 23 Z",
    ],
    ink: [
      "M-25 5 L-18 8 L-18 17 C-19 22 -25 21 -25 17 Z",
      "M22 7 L29 4 L29 16 C29 21 22 22 22 17 Z",
    ],
  },
  {
    id: "focused-heavy",
    family: "focused",
    number: "F3",
    name: "Heavy pupils",
    note: "Broader pupils. Bold and watchful.",
    cuts: [
      "M-43 -4 C-31 0 -18 6 -7 9 L-11 27 C-23 30 -36 23 -41 16 Z",
      "M6 9 C19 5 31 -2 43 -4 L41 17 C34 26 23 29 11 26 Z",
    ],
    ink: [
      "M-32 -3 L-16 3 L-16 17 C-16 25 -21 26 -26 24 C-31 22 -32 18 -32 13 Z",
      "M17 3 L33 -4 L33 13 C33 21 30 25 25 25 C19 25 17 21 17 15 Z",
    ],
  },
  {
    id: "focused-sharp",
    family: "focused",
    number: "F4",
    name: "Sharp",
    note: "Tapered light shapes. More machine.",
    cuts: [
      "M-43 -5 C-29 0 -17 7 -6 11 L-12 23 C-24 23 -36 12 -43 -5 Z",
      "M6 11 C20 5 32 -1 43 -6 C40 10 28 22 12 23 Z",
    ],
  },
  {
    id: "focused-raised",
    family: "focused",
    number: "F5",
    name: "Raised brow",
    note: "One lid higher. A skeptical edge.",
    cuts: [
      "M-43 -2 C-32 2 -18 9 -7 12 L-11 26 C-23 28 -36 23 -41 15 Z",
      "M7 5 C20 -1 32 -6 42 -7 L41 17 C36 28 23 32 12 27 Z",
    ],
    ink: [
      "M-25 4 L-17 8 L-17 19 C-20 24 -25 22 -25 17 Z",
      "M21 -3 L29 -6 L29 17 C28 24 22 25 21 18 Z",
    ],
  },
  {
    id: "focused-square",
    family: "focused",
    number: "F6",
    name: "Square cut",
    note: "Clipped corners. Old display energy.",
    cuts: ["M-42 -3 L-7 9 L-10 26 L-31 24 L-41 15 Z", "M7 9 L42 -4 L41 16 L31 24 L11 27 Z"],
    ink: ["M-28 0 L-17 4 L-18 21 L-28 19 Z", "M19 4 L30 -1 L30 18 L20 21 Z"],
  },
  {
    id: "joined",
    number: "09",
    name: "Joined eyes",
    note: "One big double-lobed shape, two tiny pupils.",
    scale: 0.88,
    cuts: [
      "M0 -16 C-10 -27 -27 -25 -37 -14 C-46 -4 -48 14 -44 29 C-40 43 -23 46 -11 38 C-6 35 -2 31 0 28 C4 34 10 39 20 41 C35 44 44 35 46 21 C49 5 43 -13 31 -20 C20 -26 7 -23 0 -16 Z",
    ],
    ink: [
      "M-5 8 C-8 8 -9 12 -9 16 C-9 21 -7 23 -5 22 C-2 22 -2 18 -2 15 C-2 11 -3 8 -5 8 Z",
      "M5 8 C2 8 2 12 2 16 C2 20 3 22 5 22 C8 22 8 18 8 15 C8 11 7 8 5 8 Z",
    ],
  },
];

export const EYE_STYLES = DESIGNS.map(({ id, number, name, note, family }) => ({
  id,
  number,
  name,
  note,
  family,
}));

export const FOCUSED_STYLES = EYE_STYLES.filter((style) => style.family === "focused");

export const DEFAULT_EYES = "joined";

const MARKS = new Map(
  DESIGNS.map((design) => {
    const marks = [];

    for (const [group, kind, color] of [
      ["cuts", "fill", "paper"],
      ["ink", "fill", "ink"],
      ["strokes", "stroke", "paper"],
    ]) {
      for (const [index, data] of (design[group] ?? []).entries()) {
        for (const [contourIndex, contour] of pathContours(data, 1.3).entries()) {
          const id = `front/eyes/${design.id}/${group}/${index}/${contourIndex}`;
          const seed = hash(id);
          marks.push({
            id,
            kind,
            color,
            role: group === "ink" ? "pupil" : "eye",
            closed: contour.closed,
            points: contour.points.map(([x, y]) => [
              (x + noise1(y / 11, seed) * 0.22) * (design.scale ?? 1),
              10 + (y - 10 + noise1(x / 14, seed + 1) * 0.22) * (design.scale ?? 1),
              60,
            ]),
          });
        }
      }
    }

    return [design.id, marks];
  }),
);

const CLOSED_EYES = pathContours("M-33 13 C-25 19 -14 20 -5 14 M5 14 C14 20 26 19 33 13", 1.3).map(
  (contour, index) => ({
    id: `front/eyes/joined/closed/${index}`,
    kind: "stroke",
    color: "paper",
    role: "lid",
    closed: false,
    points: contour.points.map(([x, y]) => [x, y, 60]),
  }),
);

function resolveEyePose(pose) {
  const { blink = 0, gazeX = 0, gazeY = 0 } = pose;

  if (![blink, gazeX, gazeY].every(Number.isFinite)) {
    throw new Error("Eye motion values must be finite");
  }

  const closure = Math.max(0, Math.min(1, blink));
  const dx = Math.max(-6, Math.min(6, gazeX));
  const dy = Math.max(-3, Math.min(3, gazeY));

  return { closure, dx, dy };
}

export function eyeMarks(style = DEFAULT_EYES, pose = {}) {
  if (!MARKS.has(style)) {
    throw new Error(`Unknown eye style: ${style}`);
  }

  const base = MARKS.get(style);

  if (style !== "joined") {
    return base;
  }

  const { closure, dx, dy } = resolveEyePose(pose);

  if (closure > 0.93) {
    return CLOSED_EYES;
  }

  if (!closure && !dx && !dy) {
    return base;
  }

  return base.map((mark) =>
    !closure && mark.role === "eye"
      ? mark
      : {
          ...mark,
          points: mark.points.map(([x, y, z]) =>
            mark.role === "pupil" ? [x + dx, y + dy, z] : [x, 15 + (y - 15) * (1 - closure), z],
          ),
        },
  );
}
