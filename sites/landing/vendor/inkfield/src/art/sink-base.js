import { pathContours } from "../engine/svg-path.js";
import { ellipse, transform } from "../engine/geometry.js";
import { sinkLettering } from "./sink-lettering.js";

export class SinkDrawing {
  constructor(id, width = 1.65) {
    this.id = id;
    this.width = width;
    this.marks = [];
  }
  add(id, points, kind = "stroke", color = "#000000", closed = false) {
    const mark = {
      id: `${this.id}/${id}`,
      points: transform(points, { scale: 3 }),
      kind,
      color,
      closed,
      width: this.width * 3,
      tool: kind === "fill" ? "wax" : "carbon",
    };

    if (kind === "stroke") {
      mark.uniform = true;
    }

    this.marks.push(mark);
  }
  path(id, d, kind = "stroke", color = "#000000") {
    pathContours(d, 0.24).forEach((contour, i) =>
      this.add(`${id}/${i}`, contour.points, kind, color, contour.closed),
    );
  }
  outlinedPath(id, d) {
    this.path(`${id}/paper`, d, "fill", "paper");
    this.path(`${id}/edge`, d);
  }
  ink(id, d) {
    this.path(id, d, "fill");
  }
  oval(id, x, y, rx, ry, angle = 0, filled = false) {
    this.add(id, ellipse(x, y, rx, ry, angle), filled ? "fill" : "stroke", "#000000", true);
  }
  letters(text, face, id) {
    this.marks.push(
      ...sinkLettering(text, face, {
        id: `${this.id}/letters/${id}`,
        width: this.width,
      }).map((mark) => ({
        ...mark,
        points: transform(mark.points, { scale: 3 }),
        width: this.width * 3,
      })),
    );
  }
  finish() {
    return { width: 900, height: 990, marks: this.marks };
  }
}

export function sinkWater() {
  const d = new SinkDrawing("sink-b", 1.7);
  d.outlinedPath(
    "water",
    "M129 82 L137 83 L135 108 L141 125 L134 140 L137 153 L148 156 L140 164 L128 161 L121 167 L117 160 L125 154 L123 139 L131 124 L125 109 Z",
  );
  d.path("splash", "M111 152 L106 145 M148 148 L154 142 M111 169 C126 178 146 177 155 170");

  return d.finish();
}

export function sinkBasin() {
  const d = new SinkDrawing("sink-d", 1.55);
  d.outlinedPath(
    "body",
    "M32 157 C70 181 123 213 173 239 L276 161 C275 179 277 208 271 219 C243 242 208 279 183 297 C177 301 174 299 168 296 L45 228 C34 222 38 208 35 192 Z",
  );
  d.ink(
    "body/under",
    "M38 206 C43 216 46 220 57 227 L170 288 C177 291 181 291 187 287 C212 270 241 239 265 219 L269 223 C238 254 207 279 183 297 C177 301 174 299 168 296 L45 228 C38 224 38 218 38 206 Z",
  );
  d.path("body/seam", "M173 239 C172 254 178 282 178 299");
  d.outlinedPath(
    "rim",
    "M23 145 C57 124 103 96 134 79 C141 75 146 78 153 81 L277 141 C286 146 282 152 277 157 L180 242 C175 247 170 244 164 241 L27 163 C20 159 19 151 23 145 Z",
  );
  d.path("rim/lip", "M24 154 C65 179 120 210 173 240");
  d.outlinedPath(
    "bowl",
    "M56 145 C82 127 118 108 139 103 C153 103 198 126 239 146 C251 152 252 157 243 166 L181 218 C176 223 168 223 162 219 C124 199 88 180 58 162 C47 156 47 151 56 145 Z",
  );
  d.ink(
    "bowl/corner",
    "M56 145 C82 127 118 108 139 103 C145 103 152 106 161 109 C135 106 117 126 108 128 C82 140 61 149 58 162 C47 156 47 151 56 145 Z",
  );
  d.oval("drain", 177, 184, 9, 4, 0.35, true);
  d.outlinedPath(
    "handle/cross",
    "M207 58 C203 54 206 50 211 53 L218 60 L225 55 C231 52 234 57 229 61 L224 64 L233 69 C239 73 236 78 231 76 L219 70 L213 76 C207 80 203 75 208 71 L212 66 L204 63 C198 61 201 55 207 58 Z",
  );
  d.letters(
    "EVERY\nFEATURE",
    [
      [48, 176],
      [162, 241],
      [166, 279],
      [49, 218],
    ],
    "front",
  );
  d.letters(
    "YOU\nNEED",
    [
      [190, 239],
      [265, 178],
      [264, 214],
      [194, 278],
    ],
    "side",
  );

  return d.finish();
}
