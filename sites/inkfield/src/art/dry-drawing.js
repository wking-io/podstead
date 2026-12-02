import { pathContours } from "../engine/svg-path.js";
import { ellipse, transform } from "../engine/geometry.js";

export class DryDrawing {
  constructor(id, width = 1.55) {
    this.id = id;
    this.width = width;
    this.marks = [];
  }

  add(id, points, kind = "stroke", color = "#000000", closed = false) {
    this.marks.push({
      id: `${this.id}/${id}`,
      points: transform(points, { scale: 3 }),
      kind,
      color,
      closed,
      width: this.width * 3,
      tool: kind === "fill" ? "wax" : "carbon",
      ...(kind === "stroke" ? { uniform: true } : {}),
    });
  }

  path(id, data, kind = "stroke", color = "#000000") {
    pathContours(data, 0.24).forEach((contour, index) => {
      this.add(`${id}/${index}`, contour.points, kind, color, contour.closed);
    });
  }

  shape(id, data) {
    this.path(`${id}/paper`, data, "fill", "paper");
    this.path(`${id}/edge`, data);
  }

  ink(id, data) {
    this.path(id, data, "fill");
  }

  oval(id, x, y, rx, ry, { fill = false, color = "#000000", angle = 0 } = {}) {
    this.add(
      id,
      ellipse(x, y, rx, ry, angle),
      fill ? "fill" : "stroke",
      color,
      true,
    );
  }

  group(placement, draw) {
    const start = this.marks.length;
    draw(this);

    for (const mark of this.marks.slice(start)) {
      mark.points = transform(
        mark.points.map(([x, y]) => [x / 3, y / 3]),
        placement,
      ).map(([x, y]) => [x * 3, y * 3]);
    }
  }

  finish() {
    return { width: 900, height: 990, marks: this.marks };
  }
}
