import { pathContours } from "../engine/svg-path.js";
import { projectFace } from "../engine/perspective.js";
import { random } from "../engine/random.js";

const GLYPHS = {
  E: "M0.4 0.5 C3 0.1 6.6 0 9.5 0.3 L9.3 3.1 L3.2 3.4 L3.1 6.5 L8.2 6.3 L8.3 9.1 L3.1 9.4 L3.3 12.8 L9.5 12.5 L9.4 15.6 C6 16 3.3 15.8 0.2 15.7 Z",
  V: "M0 0.4 L3.1 0.1 L5.2 11.5 L7.4 0.2 L10.5 0.4 L7.2 15.7 C5.9 16 4.7 16 3.4 15.7 Z",
  R: "M0.2 15.7 L0.5 0.4 C3.3 -0.1 7.7 -0.4 9.2 2.1 C10.7 4.6 9.9 7.7 7.5 8.9 L10.5 15.7 L6.9 15.8 L4.3 9.5 L3.3 9.6 L3.4 15.7 Z M3.4 3.1 L3.3 6.8 C7.7 7.4 7.8 2.7 3.4 3.1 Z",
  Y: "M0 0.4 L3.3 0 L5.1 6.4 L7.3 0.2 L10.6 0.4 L6.6 9.7 L6.7 15.7 L3.4 15.8 L3.5 9.5 Z",
  F: "M0.3 15.7 L0.5 0.4 L9.6 0.2 L9.4 3.2 L3.4 3.3 L3.2 6.8 L8 6.5 L8.1 9.5 L3.2 9.7 L3.4 15.7 Z",
  A: "M0 15.7 L3.4 0.4 C4.6 -0.1 6.2 0 7.5 0.3 L11 15.7 L7.8 15.9 L7.1 12.2 L3.8 12.2 L3.2 15.8 Z M4.3 9.3 L6.5 9.3 L5.3 3.5 Z",
  T: "M0 0.5 L10.5 0.2 L10.4 3.5 L6.8 3.4 L6.9 15.7 L3.6 15.8 L3.8 3.5 L0.2 3.6 Z",
  U: "M0.3 0.4 L3.5 0.2 L3.3 10.9 C3.1 14 7 13.9 7 10.9 L7.2 0.3 L10.4 0.2 L10.3 11.4 C10.1 18 0.1 17.5 0.2 11.5 Z",
  O: "M5.1 0 C9.3 -0.3 10.6 3.1 10.5 8 C10.6 12.8 9.1 16.4 5 16 C0.8 16.1 -0.2 12.7 0 8 C-0.1 3.1 1.1 0.2 5.1 0 Z M5.2 3 C3.1 2.9 3.1 5.3 3.1 8 C3 11 3.1 13 5.2 13 C7.2 13 7.3 10.8 7.3 8 C7.4 5.1 7.2 3.1 5.2 3 Z",
  N: "M0.2 15.7 L0.4 0.4 L3.6 0.2 L7.3 9.2 L7.1 0.4 L10.3 0.2 L10.2 15.7 L7 15.9 L3.2 6.5 L3.4 15.8 Z",
  D: "M0.3 15.7 L0.4 0.3 C3.7 -0.1 7 -0.3 9.1 2 C11.6 4.9 11.3 11.9 8.8 14.4 C6.8 16.3 3.5 16 0.3 15.7 Z M3.6 3.1 L3.4 12.8 C8.6 13.7 8.6 2.4 3.6 3.1 Z",
};

export function sinkLettering(text, face, id, width) {
  const project = projectFace(face);
  const randomLetter = random(id);

  const total =
    Array.from(text).reduce(
      (sum, letter) => sum + (letter === " " ? 7 : 12.5),
      0,
    ) - 2;

  const marks = [];
  let cursor = 0;

  for (const [column, letter] of Array.from(text).entries()) {
    if (letter === " ") {
      cursor += 7;
      continue;
    }

    const lift = (randomLetter() - 0.5) * 0.45;
    const lean = (randomLetter() - 0.5) * 0.07;
    const contours = pathContours(GLYPHS[letter], 0.3);

    for (const [index, contour] of contours.entries()) {
      marks.push({
        id: `sink/lettering/${id}/${column}-${letter}/${index}`,
        kind: "fill",
        points: contour.points.map(([x, y]) =>
          project([(cursor + x + (y - 8) * lean) / total, (y + lift) / 16]),
        ),
        closed: true,
        color: index ? "paper" : "#000000",
        tool: "wax",
        width,
      });
    }

    cursor += 12.5;
  }

  return marks;
}
