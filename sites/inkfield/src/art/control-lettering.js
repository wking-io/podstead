import { pathContours } from "../engine/svg-path.js";

const GLYPHS = {
  Y: ["M0 0 L6 1 L10 13 L15 0 L21 0 L13 21 L13 32 L7 32 L7 21 Z"],
  O: [
    "M10 0 C2 0 0 5 0 16 C0 27 2 32 10 32 C18 32 20 27 20 16 C20 4 17 0 10 0 Z",
    "M8 7 C6 8 6 14 6 19 C6 25 8 26 11 25 C14 24 14 18 14 13 C14 6 13 5 8 7 Z",
  ],
  U: [
    "M0 0 L6 1 L6 23 C6 27 13 27 14 22 L14 0 L20 0 L20 23 C20 35 0 36 0 24 Z",
  ],
  R: [
    "M1 0 L12 0 C19 0 21 7 19 14 C18 18 16 20 13 20 L22 32 L14 32 L7 21 L7 32 L0 32 Z",
    "M7 6 L7 15 L11 15 C16 15 16 6 11 6 Z",
  ],
  P: [
    "M1 0 L12 0 C19 0 21 7 20 14 C19 20 14 22 7 21 L7 32 L0 32 Z",
    "M7 6 L7 15 L12 15 C16 14 16 6 11 6 Z",
  ],
  D: [
    "M1 0 L10 0 C18 0 21 7 21 16 C21 28 18 32 9 32 L0 32 Z",
    "M7 6 L7 26 L10 26 C15 25 15 21 15 16 C15 9 14 6 10 6 Z",
  ],
  C: [
    "M19 2 L18 9 C13 5 7 5 6 14 C5 24 10 28 18 23 L19 30 C5 38 -2 27 0 14 C1 3 8 -3 19 2 Z",
  ],
  A: [
    "M7 0 L14 0 L22 32 L15 32 L13 24 L7 24 L5 32 L0 32 Z",
    "M10 9 L8 18 L12 18 Z",
  ],
  S: [
    "M19 2 L18 9 C13 5 6 6 7 11 C8 15 22 15 20 25 C18 34 7 34 0 30 L1 23 C7 28 15 28 14 23 C13 18 -1 18 0 9 C1 0 11 -2 19 2 Z",
  ],
  T: ["M0 0 L22 0 L21 6 L14 6 L13 32 L7 32 L7 6 L0 6 Z"],
  N: ["M0 0 L6 0 L14 19 L14 0 L20 1 L20 32 L14 32 L6 13 L6 32 L0 32 Z"],
  L: ["M0 0 L7 0 L6 26 L20 26 L19 32 L0 32 Z"],
};

export function controlLettering(d) {
  const rows = [
    {
      text: "YOUR PODCAST",
      x: 31,
      y: 259,
      width: 238,
      height: 26.5,
      tilt: -0.025,
    },
    {
      text: "YOUR CONTROL",
      x: 25,
      y: 294,
      width: 250,
      height: 29,
      tilt: -0.025,
    },
  ];

  for (const [row, spec] of rows.entries()) {
    const advance = (letter) => (letter === " " ? 10 : 23);

    const total = [...spec.text].reduce(
      (sum, letter) => sum + advance(letter),
      -3,
    );

    let cursor = 0;

    for (const [column, letter] of [...spec.text].entries()) {
      if (letter === " ") {
        cursor += advance(letter);
        continue;
      }

      const lean = [0.04, 0.025, 0.02, 0.035, 0.01][column % 5];

      const angle = [-0.035, 0.025, -0.02, 0.035, -0.025, 0.015][
        (column + row) % 6
      ];

      const offset = [0, -0.8, 0.9, -0.4, 0.5, -0.6][column % 6];

      const map = ([x, y]) => {
        const dx = x - 10;
        const dy = y - 16;
        const px = 10 + dx * Math.cos(angle) - dy * Math.sin(angle);
        const py = 16 + dx * Math.sin(angle) + dy * Math.cos(angle);

        return [
          spec.x + ((cursor + px + (32 - py) * lean) / total) * spec.width,
          spec.y +
            (py / 32) * spec.height +
            (cursor / total) * spec.width * spec.tilt +
            offset,
        ];
      };

      GLYPHS[letter].forEach((data, index) => {
        pathContours(data, 0.2).forEach((contour, part) => {
          d.add(
            `letters/${row}/${column}-${letter}/${index}-${part}`,
            contour.points.map(map),
            "fill",
            index === 0 ? "#000000" : "paper",
            true,
          );
        });
      });
      cursor += advance(letter);
    }
  }
}
