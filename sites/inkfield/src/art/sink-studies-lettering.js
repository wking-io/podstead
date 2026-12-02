import { REAPER_GLYPHS } from "./reaper-lettering.js";
import { projectFace } from "../engine/perspective.js";
import { pathContours } from "../engine/svg-path.js";
import { lettering, measureLettering } from "../engine/lettering.js";

const GLYPHS = {
  ...REAPER_GLYPHS,
  E: {
    width: 66,
    outline:
      "M10 6 C22 -2 44 -2 56 3 C69 9 65 23 51 27 L32 30 L32 39 C45 34 59 37 60 47 C62 59 47 66 31 64 L29 74 C45 67 63 67 66 78 C70 93 46 105 24 101 C6 100 -1 89 0 73 L2 26 C2 17 4 10 10 6 Z",
  },
  F: {
    width: 66,
    outline:
      "M9 7 C21 0 46 -2 58 5 C70 10 67 24 52 29 L32 32 L31 42 C44 38 58 40 59 51 C59 62 44 67 31 66 L29 83 C28 101 15 107 6 96 C-2 86 0 55 1 31 C2 19 3 13 9 7 Z",
  },
  V: {
    width: 74,
    outline:
      "M4 10 C12 -5 28 0 31 14 L36 54 C43 42 45 14 52 5 C62 -7 76 2 74 21 C73 42 61 77 46 95 C35 107 20 100 14 84 C7 64 -4 28 4 10 Z",
  },
  D: {
    width: 74,
    outline:
      "M9 5 C26 -5 54 2 65 18 C81 39 74 72 57 90 C44 104 16 107 6 93 C-2 79 -1 40 2 22 C3 15 4 9 9 5 Z",
    crease: "M33 34 C42 36 42 51 32 60",
  },
};

const OFFSETS = [0, -3, 3, -2, 4, -2, 1];

const ANGLES = [-0.055, 0.035, -0.045, 0.04, -0.03, 0.065, -0.04];

export function studyLettering(
  text,
  face,
  { id, mode = "bubble", width = 1.65, fill = false, negative = false },
) {
  const project = projectFace(face);
  const lines = text.split("\n");
  const marks = [];

  if (mode === "pen") {
    const longest = Math.max(...measureLettering(text, 10, 0.13));
    const height = lines.length * 14.5 - 4.5;

    return lettering(text, {
      id,
      size: 10,
      tracking: 0.13,
      looseness: 1.5,
      seed: id,
      width,
    }).map((mark) => ({
      ...mark,
      points: mark.points.map(([x, y]) =>
        project([0.02 + (x / longest) * 0.94, 0.12 + (y / height) * 0.76]),
      ),
      color: negative ? "paper" : "#000000",
      tool: "carbon",
      uniform: true,
      width,
    }));
  }

  const totals = lines.map(
    (line) =>
      Array.from(line).reduce((sum, c) => sum + GLYPHS[c].width + 10, 0) - 10,
  );

  const longest = Math.max(...totals);
  lines.forEach((line, row) => {
    let cursor = (longest - totals[row]) / 2;
    Array.from(line).forEach((letter, col) => {
      const glyph = GLYPHS[letter];
      const tilt = ANGLES[(col + row * 2) % ANGLES.length];

      const projectGlyph = ([x, y]) => {
        const dx = x - glyph.width / 2,
          dy = y - 50;

        return project([
          0.025 +
            ((cursor +
              glyph.width / 2 +
              dx * Math.cos(tilt) -
              dy * Math.sin(tilt)) /
              longest) *
              0.95,
          0.12 +
            ((row * 130 +
              50 +
              dx * Math.sin(tilt) +
              dy * Math.cos(tilt) +
              OFFSETS[(col + row) % OFFSETS.length]) /
              (lines.length * 130 - 30)) *
              0.76,
        ]);
      };

      const add = (d, suffix, kind, color) =>
        pathContours(d, 0.7).forEach((contour, i) =>
          marks.push({
            id: `${id}/${row}/${col}-${letter}/${suffix}-${i}`,
            points: contour.points.map(projectGlyph),
            kind,
            color,
            closed: contour.closed,
            width,
            uniform: true,
            tool: kind === "fill" ? "wax" : "carbon",
          }),
        );

      add(
        glyph.outline,
        "body",
        "fill",
        negative ? "paper" : fill ? "#000000" : "paper",
      );

      if (!fill && !negative) {add(glyph.outline, "edge", "stroke", "#000000");}

      if (glyph.crease)
        {add(glyph.crease, "counter", "stroke", fill ? "paper" : "#000000");}

      cursor += glyph.width + 10;
    });
  });

  return marks;
}
