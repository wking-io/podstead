import { pathContours } from "../engine/svg-path.js";

const GLYPHS = {
  Y: {
    width: 70,
    outline:
      "M5 5 C12 -3 21 0 25 9 L36 31 L49 7 C54 -3 69 0 69 11 C67 24 53 45 47 52 L47 88 C48 103 25 105 24 89 L24 53 C15 41 3 23 2 14 C1 10 2 7 5 5 Z",
  },
  O: {
    width: 72,
    outline: "M39 0 C17 -2 3 14 1 43 C-2 72 7 98 32 100 C56 103 71 83 73 54 C75 26 64 1 39 0 Z",
    hole: "M36 24 C28 24 25 35 25 51 C25 68 29 77 36 76 C43 75 48 65 48 49 C48 34 44 24 36 24 Z",
  },
  U: {
    width: 72,
    outline:
      "M11 0 C0 1 1 24 2 52 C3 85 12 100 35 100 C60 100 70 79 70 50 L71 12 C71 -3 49 -2 48 12 L47 54 C47 70 43 78 35 78 C28 78 25 68 25 54 L26 14 C28 3 21 0 11 0 Z",
  },
  R: {
    width: 74,
    outline:
      "M8 4 C20 -2 43 -1 56 5 C74 13 75 44 58 54 L73 81 C81 96 62 106 52 94 L33 66 L31 88 C30 103 8 105 5 91 L2 25 C1 15 2 7 8 4 Z",
    hole: "M28 22 L29 42 C39 44 48 40 48 32 C48 24 39 20 28 22 Z",
  },
  P: {
    width: 69,
    outline:
      "M9 3 C24 -2 45 -1 56 7 C73 18 73 42 62 56 C55 65 44 68 29 65 L30 88 C31 102 8 105 5 90 L2 22 C1 12 3 6 9 3 Z",
    hole: "M27 23 L28 44 C39 46 46 41 46 33 C46 25 39 21 27 23 Z",
  },
  D: {
    width: 74,
    outline:
      "M10 2 C29 -3 52 3 64 19 C78 38 76 66 64 84 C52 102 29 105 10 98 C0 95 1 82 1 66 L2 23 C2 12 3 5 10 2 Z",
    hole: "M27 24 L26 76 C42 79 49 67 49 50 C49 32 42 22 27 24 Z",
  },
  C: {
    width: 69,
    outline:
      "M61 5 C49 -3 28 -1 15 12 C0 27 -4 57 4 77 C12 101 36 106 55 96 C70 88 76 72 64 65 C54 60 49 75 38 76 C27 77 23 66 24 49 C25 31 32 22 42 24 C51 27 57 32 64 24 C70 17 67 9 61 5 Z",
  },
  A: {
    width: 73,
    outline:
      "M3 80 L22 14 C26 0 40 -4 49 3 C57 11 62 35 66 53 L74 83 C79 99 57 106 52 92 L48 79 L26 80 L23 91 C19 106 -2 100 1 88 Z",
    hole: "M31 58 L44 57 L37 29 Z",
  },
  S: {
    width: 66,
    outline:
      "M56 3 C40 -4 18 0 7 16 C-5 34 4 52 21 59 L37 66 C46 71 37 80 29 78 C17 76 12 67 4 75 C-6 86 9 100 28 101 C50 104 67 88 67 69 C67 55 54 45 40 40 L27 34 C20 30 26 22 35 23 C45 24 52 31 60 23 C68 15 65 6 56 3 Z",
  },
  T: {
    width: 72,
    outline:
      "M9 1 C25 -1 53 -1 64 2 C78 5 77 23 64 25 L48 25 L49 87 C50 104 25 105 24 89 L24 26 L9 27 C-5 28 -4 3 9 1 Z",
  },
  N: {
    width: 75,
    outline:
      "M10 0 C20 -3 25 4 30 14 L49 52 L48 13 C47 -3 70 -4 72 11 L74 84 C74 100 59 106 49 94 C43 86 35 65 25 47 L27 87 C28 104 5 106 3 89 L1 20 C0 10 2 2 10 0 Z",
  },
  L: {
    width: 63,
    outline:
      "M12 0 C24 -2 28 5 27 17 L25 74 L50 73 C68 72 70 95 54 99 C43 102 18 102 9 98 C0 95 1 86 1 73 L2 17 C2 6 4 1 12 0 Z",
  },
};

const CONTOURS = Object.fromEntries(
  Object.entries(GLYPHS).map(([letter, glyph]) => [
    letter,
    {
      width: glyph.width,
      outer: pathContours(glyph.outline, 0.45),
      holes: glyph.hole ? pathContours(glyph.hole, 0.45) : [],
    },
  ]),
);

export function topArc(t) {
  const a = -1.11 + t * 2.22;

  return [150 + 111 * Math.sin(a), 148 - 103 * Math.cos(a)];
}

export function bottomArc(t) {
  return [37 + 233 * t, 232 + 25 * Math.sin(Math.PI * t)];
}

function guide(curve) {
  let length = 0;

  const points = Array.from({ length: 401 }, (_, index) => {
    const t = index / 400;
    const p = curve(t);
    const before = curve(Math.max(0, t - 0.001));
    const after = curve(Math.min(1, t + 0.001));

    if (index) {
      const prev = curve((index - 1) / 400);
      length += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    }

    return {
      x: p[0],
      y: p[1],
      angle: Math.atan2(after[1] - before[1], after[0] - before[0]),
      distance: length,
    };
  });

  return { points, length };
}

const offset = (point, distance) => [
  point.x - Math.sin(point.angle) * distance,
  point.y + Math.cos(point.angle) * distance,
];

export function inkHeadband(d, curve, height) {
  const { points } = guide(curve);

  d.add(
    "letters/headband-solid",
    [
      ...points.map((p) => offset(p, -height - 4)),
      ...points
        .slice()
        .reverse()
        .map((p) => offset(p, 4)),
    ],
    "fill",
    "#000000",
    true,
  );
}

function paintLetterDepth(d, letters) {
  for (const letter of letters) {
    for (const [i, pts] of letter.outer.entries()) {
      d.add(
        `${letter.id}/depth/${i}`,
        pts.map(([x, y]) => [x + 1.35, y + 1.7]),
        "fill",
        "#000000",
        true,
      );
    }
  }
}

function clearLetterFaces(d, letters, depth) {
  for (const letter of letters) {
    for (const [i, pts] of letter.outer.entries()) {
      d.add(`${letter.id}/clear/${i}`, pts, "fill", "paper", true);

      if (!depth) {
        d.add(`${letter.id}/clear-edge/${i}`, pts, "stroke", "paper", true);
      }
    }
  }
}

function paintLetterFaces(d, letters, mode) {
  for (const letter of letters) {
    for (const [i, pts] of letter.outer.entries()) {
      d.add(
        `${letter.id}/face/${i}`,
        pts,
        mode === "outline" ? "stroke" : "fill",
        mode === "negative" ? "paper" : "#000000",
        true,
      );
    }

    for (const [i, pts] of letter.holes.entries()) {
      if (mode === "outline") {
        d.add(`${letter.id}/counter/${i}`, pts, "stroke", "#000000", true);
      } else {
        d.add(
          `${letter.id}/counter/${i}`,
          pts,
          "fill",
          mode === "negative" ? "#000000" : "paper",
          true,
        );
      }
    }
  }
}

export function arcLettering(
  d,
  id,
  text,
  { curve, height = 29, mode = "filled", bounce = 0.65, depth = false },
) {
  const { points, length } = guide(curve);
  const tracking = 10;
  const measure = (letter) => (letter === " " ? 33 : CONTOURS[letter].width + tracking);
  const total = [...text].reduce((sum, letter) => sum + measure(letter), -tracking);
  const sx = length / total;
  const sy = height / 100;

  const shifts = [0, 0.5, -0.55, 0.35, 0, -0.45, 0.65, -0.4, 0.3, -0.35, 0.25, 0];

  const rotations = [
    -0.025, 0.014, -0.018, 0.025, 0, -0.014, 0.022, -0.026, 0.014, -0.01, 0.026, -0.016,
  ];

  let cursor = 0;
  const letters = [];

  for (const [index, letter] of [...text].entries()) {
    if (letter === " ") {
      cursor += measure(letter);
      continue;
    }

    const glyph = CONTOURS[letter];
    const distance = (cursor + glyph.width / 2) * sx;
    const position = points.find((p) => p.distance >= distance) ?? points.at(-1);
    const angle = position.angle + rotations[index] * bounce;

    const project = ([x, y]) => {
      const dx = (x - glyph.width / 2) * sx;
      const dy = (y - 100) * sy + shifts[index] * bounce;

      return [
        position.x + dx * Math.cos(angle) - dy * Math.sin(angle),
        position.y + dx * Math.sin(angle) + dy * Math.cos(angle),
      ];
    };

    letters.push({
      id: `${id}/${index}-${letter}`,
      outer: glyph.outer.map((c) => c.points.map(project)),
      holes: glyph.holes.map((c) => c.points.map(project)),
    });
    cursor += measure(letter);
  }

  if (depth) {
    paintLetterDepth(d, letters);
  }

  if (mode !== "negative") {
    clearLetterFaces(d, letters, depth);
  }

  paintLetterFaces(d, letters, mode);
}
