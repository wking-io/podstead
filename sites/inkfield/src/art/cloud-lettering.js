import { REAPER_GLYPHS } from "./reaper-lettering.js";
import { pathContours } from "../engine/svg-path.js";

const GLYPHS = {
  ...REAPER_GLYPHS,
  P: {
    width: 71,
    outline:
      "M6 24 C10 5 26 -3 44 1 C63 3 73 19 69 37 C67 54 51 65 34 64 C37 80 33 99 21 100 C6 103 1 87 1 68 C0 48 1 34 6 24 Z",
    crease: "M34 23 C40 25 41 34 34 40",
  },
  D: {
    width: 74,
    outline:
      "M9 5 C26 -5 54 2 65 18 C81 39 74 72 57 90 C44 104 16 107 6 93 C-2 79 -1 40 2 22 C3 15 4 9 9 5 Z",
    crease: "M33 34 C42 36 42 51 32 60",
  },
};

const OFFSETS = [0, 2, -2, 1, 0, -3, 2, -1, 2, 0, -2, 1];

const ANGLES = [
  -0.045, 0.035, -0.03, 0.035, 0, -0.04, 0.03, -0.035, 0.025, -0.04, 0.03,
  -0.02,
];

export function cloudLettering(drawing) {
  for (const [row, spec] of [
    { text: "YOUR PODCAST", x: 27, y: 22, width: 246, tilt: -0.025 },
    { text: "YOUR CONTROL", x: 24, y: 285, width: 252, tilt: -0.045 },
  ].entries()) {
    const measure = (letter) =>
      letter === " " ? 37 : GLYPHS[letter].width + 9;

    const total = [...spec.text].reduce(
      (sum, letter) => sum + measure(letter),
      -9,
    );

    const size = spec.width / total;
    let cursor = 0;

    for (const [column, letter] of [...spec.text].entries()) {
      if (letter === " ") {
        cursor += measure(letter);
        continue;
      }

      const glyph = GLYPHS[letter];
      const angle = ANGLES[(column + row * 3) % ANGLES.length];

      const project = ([x, y]) => {
        const dx = x - glyph.width / 2;
        const dy = y - 50;

        return [
          spec.x +
            size *
              (cursor +
                glyph.width / 2 +
                dx * Math.cos(angle) -
                dy * Math.sin(angle)),
          spec.y +
            size *
              (50 +
                dx * Math.sin(angle) +
                dy * Math.cos(angle) +
                OFFSETS[column]) +
            cursor * size * spec.tilt,
        ];
      };

      const add = (data, suffix, kind, color) => {
        pathContours(data, 0.6).forEach((contour, index) => {
          drawing.add(
            `letters/${row}/${column}-${letter}/${suffix}/${index}`,
            contour.points.map(project),
            kind,
            color,
            contour.closed,
          );
        });
      };

      add(glyph.outline, "paper", "fill", "paper");
      add(glyph.outline, "edge", "stroke", "#000000");

      if (glyph.crease) {
        add(glyph.crease, "crease", "stroke", "#000000");
      }

      cursor += measure(letter);
    }
  }
}
