import { projectFace } from "../engine/perspective.js";
import { lettering, measureLettering } from "../engine/lettering.js";

export function sinkLettering(text, face, { id, width }) {
  const project = projectFace(face);
  const lines = text.split("\n");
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
    color: "#000000",
    tool: "carbon",
    uniform: true,
    width,
  }));
}
