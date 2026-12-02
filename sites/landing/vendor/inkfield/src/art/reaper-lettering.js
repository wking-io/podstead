import { pathContours } from "../engine/svg-path.js";
import { transform } from "../engine/geometry.js";

export const REAPER_GLYPHS = {
  S: {
    width: 67,
    outline:
      "M60 14 C55 -2 36 -4 21 4 C5 12 0 27 5 40 C9 51 24 57 32 60 C19 56 5 61 2 73 C-2 89 15 101 33 100 C54 101 69 88 69 70 C69 53 56 44 43 39 C57 44 67 30 60 14 Z",
  },
  L: {
    width: 61,
    outline:
      "M28 3 C14 -5 7 9 6 24 C3 42 0 66 3 83 C5 99 18 103 33 96 C50 89 65 70 60 57 C56 46 41 50 31 63 C33 45 40 12 28 3 Z",
  },
  A: {
    width: 70,
    outline:
      "M3 83 C4 62 16 21 31 5 C41 -6 55 0 62 16 C69 37 73 70 69 88 C66 101 53 103 46 91 C42 84 40 76 40 70 C33 89 23 104 11 98 C4 96 2 91 3 83 Z",
    crease: "M36 41 C40 37 41 31 40 27",
  },
  H: {
    width: 73,
    outline:
      "M4 14 C8 -3 23 -3 29 11 C32 19 33 27 34 36 C35 19 40 1 51 2 C68 2 69 23 71 42 C74 65 72 91 62 98 C47 107 42 82 37 67 C35 83 30 104 17 99 C3 96 1 74 1 54 C0 37 0 24 4 14 Z",
  },
  Y: {
    width: 68,
    outline:
      "M5 10 C13 -3 26 2 29 14 C32 25 30 36 27 46 C36 35 35 13 44 5 C53 -4 65 4 67 18 C72 48 53 80 30 96 C18 104 4 97 8 85 C10 78 19 74 29 64 C12 70 1 61 0 47 C-1 31 0 18 5 10 Z",
  },
  O: {
    width: 70,
    outline: "M38 1 C18 1 4 20 1 46 C-3 73 9 96 27 99 C48 103 65 84 69 56 C74 30 61 -2 38 1 Z",
    crease: "M37 42 C39 48 35 56 30 60",
  },
  U: {
    width: 73,
    outline:
      "M9 5 C21 -5 33 4 33 18 C30 36 26 49 31 56 C27 35 37 7 47 2 C59 -4 68 6 70 22 C74 47 67 80 51 94 C35 107 15 99 7 82 C-1 62 -1 36 1 20 C2 13 5 8 9 5 Z",
  },
  R: {
    width: 72,
    outline:
      "M5 29 C10 7 23 -3 44 0 C66 2 76 24 67 45 C65 51 62 55 60 58 C72 71 76 90 65 97 C54 106 45 92 38 76 C40 93 33 104 20 99 C2 94 -2 54 5 29 Z",
    crease: "M35 22 C39 27 38 34 32 40",
  },
  T: {
    width: 76,
    outline:
      "M6 8 C22 0 55 -4 70 3 C85 10 79 23 65 29 C59 31 55 31 50 30 C52 52 56 79 48 94 C43 104 29 104 23 92 C16 77 18 53 20 33 C9 36 0 29 0 21 C0 15 2 11 6 8 Z",
  },
  I: {
    width: 30,
    outline:
      "M19 30 C27 31 28 46 28 63 C28 80 23 99 14 99 C2 98 0 78 2 61 C3 43 8 29 19 30 Z M21 2 C28 1 32 6 28 13 C24 19 16 20 13 15 C10 9 14 3 21 2 Z",
  },
  N: {
    width: 74,
    outline:
      "M2 74 C-1 54 0 23 8 9 C19 -8 31 6 40 27 C43 34 47 43 50 52 C47 36 38 9 47 2 C57 -8 69 9 72 28 C78 52 77 83 65 96 C51 109 36 82 26 62 C29 78 29 99 17 100 C6 102 3 85 2 74 Z",
  },
  G: {
    width: 76,
    outline:
      "M54 5 C45 -5 27 1 14 16 C0 34 -6 64 5 83 C16 106 45 106 63 88 C78 72 81 47 67 41 C53 35 32 46 32 57 C32 65 44 66 52 62 C44 74 26 69 25 55 C24 42 37 30 48 23 C57 19 60 11 54 5 Z",
  },
  C: {
    width: 71,
    outline:
      "M55 5 C44 -4 28 2 17 15 C2 33 -4 61 3 80 C11 101 30 106 47 97 C64 89 77 67 69 54 C62 41 43 48 32 61 C32 45 41 33 51 25 C61 18 63 10 55 5 Z",
  },
};

const CONTOURS = Object.fromEntries(
  Object.entries(REAPER_GLYPHS).map(([letter, glyph]) => [
    letter,
    {
      ...glyph,
      outlines: pathContours(glyph.outline, 1),
      creases: glyph.crease ? pathContours(glyph.crease, 1) : [],
    },
  ]),
);

const ROWS = [
  {
    text: "SLASH YOUR",
    x: 140,
    y: 793,
    size: 90,
    tilt: -0.12,
    offsets: [0, 2, -3, 0, -5, 0, 3, -2, 0, -3],
    angles: [-0.06, 0.06, 0.03, -0.04, -0.06, 0, 0.03, 0.08, 0.01, -0.04],
  },
  {
    text: "HOSTING COSTS",
    x: 150,
    y: 907,
    size: 78,
    tilt: -0.12,
    offsets: [0, -2, 1, -2, 3, -2, -3, 0, 0, -3, 1, -1, -3],
    angles: [-0.03, 0.03, -0.04, 0.06, -0.03, -0.05, 0.03, 0, 0.03, -0.03, 0.03, 0.04, -0.04],
  },
];

export function reaperLettering(width) {
  const marks = ROWS.flatMap((row, rowIndex) => {
    let cursor = 0;

    return Array.from(row.text).flatMap((letter, column) => {
      if (letter === " ") {
        cursor += row.size * 0.37;

        return [];
      }

      const glyph = CONTOURS[letter];

      const position = {
        x: row.x + cursor,
        y: row.y + cursor * row.tilt + row.offsets[column],
        scale: row.size / 100,
        rotation: row.angles[column],
      };

      const id = `reaper/lettering/${rowIndex}/${column}-${letter}`;

      const mark = (contour, suffix, kind, color) => {
        const stroke = {
          id: `${id}/${suffix}`,
          kind,
          color,
          points: transform(contour.points, position),
          closed: contour.closed,
          width,
          tool: kind === "fill" ? "wax" : "carbon",
        };

        if (kind === "stroke") {
          stroke.uniform = true;
        }

        return stroke;
      };

      cursor += (glyph.width + 7) * position.scale;

      return [
        ...glyph.outlines.map((contour, i) =>
          mark(
            {
              ...contour,
              points: contour.points.map(([x, y]) => [
                (x - glyph.width / 2) * 1.16 + glyph.width / 2,
                (y - 50) * 1.27 + 50,
              ]),
            },
            `paper-${i}`,
            "fill",
            "paper",
          ),
        ),
        ...glyph.outlines.map((contour, i) => mark(contour, `edge-${i}`, "stroke", "#000000")),
        ...glyph.creases.map((contour, i) => mark(contour, `crease-${i}`, "stroke", "#000000")),
      ];
    });
  });

  return [
    {
      id: "reaper/lettering/lower-knockout",
      kind: "fill",
      color: "paper",
      points: [
        [0, 850],
        [900, 742],
        [900, 1113],
        [0, 1113],
      ],
      closed: true,
      width,
      tool: "wax",
    },
    ...marks.filter((mark) => mark.color === "paper"),
    ...marks.filter((mark) => mark.color !== "paper"),
  ];
}
