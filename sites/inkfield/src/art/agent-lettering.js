import { pathContours } from "../engine/svg-path.js";

// Drawn for this phrase: rounded lowercase forms, with slightly uneven bowls and stems.
// These are pigment shapes, not text rendered through an installed font.
const GLYPHS = {
  a: {
    width: 68,
    paths: [
      "M45 37 C32 26 11 32 5 48 C-3 65 2 91 16 98 C27 104 39 99 46 91 L47 99 L65 98 L63 34 L47 34 Z",
      "M32 50 C20 48 17 59 18 70 C19 83 28 87 36 80 C43 75 44 59 37 53 C35 51 34 50 32 50 Z",
    ],
  },
  g: {
    width: 70,
    paths: [
      "M45 38 C32 27 12 32 5 49 C-3 68 2 89 17 96 C28 102 39 97 45 89 L44 101 C43 116 22 115 11 108 L7 124 C25 137 60 131 63 109 L65 34 L48 34 Z",
      "M32 50 C21 48 17 59 18 71 C19 82 28 86 36 79 C43 73 44 59 37 53 C35 51 34 50 32 50 Z",
    ],
  },
  e: {
    width: 68,
    paths: [
      "M63 72 L20 74 C23 88 42 88 56 79 L64 92 C43 108 11 104 3 81 C-7 54 9 28 32 30 C56 28 67 45 63 72 Z",
      "M20 59 L46 57 C46 47 34 43 27 48 C23 50 21 54 20 59 Z",
    ],
  },
  n: {
    width: 71,
    paths: [
      "M3 35 L20 33 L21 42 C31 27 52 28 62 40 C69 49 67 72 67 98 L48 100 L49 61 C49 46 33 44 26 56 C22 64 23 83 22 99 L2 100 Z",
    ],
  },
  t: {
    width: 55,
    paths: [
      "M18 10 L38 4 L36 34 L54 33 L54 49 L36 50 L35 76 C35 87 44 88 52 82 L55 98 C36 108 15 102 15 82 L17 51 L1 51 L0 35 L18 35 Z",
    ],
  },
  f: {
    width: 57,
    paths: [
      "M16 34 L16 26 C16 5 35 -7 56 3 L53 19 C40 13 35 18 35 28 L35 34 L53 33 L53 50 L35 50 L33 99 L13 100 L15 51 L0 52 L0 35 Z",
    ],
  },
  i: {
    width: 31,
    paths: [
      "M6 35 L26 34 L24 99 L4 100 Z M16 3 C28 1 31 17 22 22 C10 28 1 17 6 8 C8 5 11 3 16 3 Z",
    ],
  },
  r: {
    width: 55,
    paths: [
      "M2 35 L20 33 L21 45 C27 33 43 27 54 35 L51 54 C39 47 26 54 24 65 L22 99 L2 100 Z",
    ],
  },
  s: {
    width: 61,
    paths: [
      "M55 36 L49 51 C39 44 24 43 22 51 C21 58 38 58 48 64 C67 75 57 99 38 102 C24 104 9 100 1 93 L8 78 C18 88 37 91 39 82 C40 75 20 74 12 68 C-2 59 2 42 15 34 C28 26 45 29 55 36 Z",
    ],
  },
};

const COMPILED = Object.fromEntries(
  Object.entries(GLYPHS).map(([key, glyph]) => [
    key,
    { ...glyph, contours: glyph.paths.map((path) => pathContours(path, 0.9)) },
  ]),
);

export function agentLettering(text, { x, y, width, id = "agent-first" }) {
  const letters = [...text];

  const advance = (letter) =>
    letter === " " ? 33 : COMPILED[letter].width + 8;

  const total = letters.reduce((sum, letter) => sum + advance(letter), -8);
  const scale = width / total;
  const angles = [-0.025, 0.035, -0.018, 0.02, -0.025, 0.012];
  const offsets = [0, -1.5, 1.2, -0.8, 1.8, -0.7];
  const marks = [];
  let cursor = 0;
  letters.forEach((letter, index) => {
    if (letter !== " ") {
      const glyph = COMPILED[letter];
      const angle = angles[index % angles.length];
      glyph.contours.forEach((contours, layer) =>
        contours.forEach((contour, part) => {
          marks.push({
            id: `${id}/${index}-${letter}/${layer}/${part}`,
            kind: "fill",
            color: layer ? "paper" : "#161616",
            tool: "wax",
            closed: true,
            points: contour.points.map(([gx, gy]) => {
              const dx = gx - glyph.width / 2,
                dy = gy - 70;

              return [
                x +
                  (cursor +
                    glyph.width / 2 +
                    dx * Math.cos(angle) -
                    dy * Math.sin(angle)) *
                    scale,
                y +
                  (70 +
                    dx * Math.sin(angle) +
                    dy * Math.cos(angle) +
                    offsets[index % offsets.length]) *
                    scale,
              ];
            }),
          });
        }),
      );
    }

    cursor += advance(letter);
  });

  return marks;
}

export const AGENT_LOCKUPS = [
  {
    id: "below",
    number: "01",
    name: "Underneath",
    width: 1000,
    height: 900,
    head: { x: 160, y: 95, width: 680 },
    text: [{ text: "agent first", x: 140, y: 595, width: 720 }],
  },
  {
    id: "beside",
    number: "02",
    name: "Alongside",
    width: 1400,
    height: 800,
    head: { x: 65, y: 185, width: 650 },
    text: [
      { text: "agent", x: 805, y: 185, width: 475 },
      { text: "first", x: 810, y: 435, width: 445 },
    ],
  },
  {
    id: "split",
    number: "03",
    name: "Above & below",
    width: 1000,
    height: 1100,
    head: { x: 160, y: 345, width: 680 },
    text: [
      { text: "agent", x: 235, y: 70, width: 530 },
      { text: "first", x: 270, y: 840, width: 460 },
    ],
  },
];
