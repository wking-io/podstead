import { pathContours } from "../engine/svg-path.js";
import { ellipse, resample, transform } from "../engine/geometry.js";
import { studyLettering } from "./sink-studies-lettering.js";
import { REAPER_SETTINGS } from "./reaper.js";

class RobotDrawing {
  constructor(id, marks = [], placement = (point) => point) {
    this.id = id;
    this.marks = marks;
    this.place = placement;
  }
  add(id, points, kind = "stroke", color = "#000000", closed = false) {
    this.marks.push({
      id: `${this.id}/${id}`,
      points: points.map(this.place).map(([x, y]) => [x * 3, y * 3]),
      kind,
      color,
      closed,
      width: 4.95,
      tool: kind === "fill" ? "wax" : "carbon",
      ...(kind === "stroke" ? { uniform: true } : {}),
    });
  }
  path(id, data, kind = "stroke", color = "#000000") {
    pathContours(data, 0.2).forEach((contour, i) =>
      this.add(`${id}/${i}`, contour.points, kind, color, contour.closed),
    );
  }
  shape(id, data) {
    this.path(`${id}/paper`, data, "fill", "paper");
    this.path(`${id}/edge`, data);
  }
  ink(id, data) {
    this.path(id, data, "fill");
  }
  cut(id, data) {
    this.path(id, data, "fill", "paper");
  }
  oval(id, x, y, rx, ry, filled = false, color = "#000000", angle = 0) {
    this.add(
      id,
      ellipse(x, y, rx, ry, angle),
      filled ? "fill" : "stroke",
      color,
      true,
    );
  }
  group(id, placement, draw) {
    draw(
      new RobotDrawing(`${this.id}/${id}`, this.marks, (point) =>
        this.place(transform([point], placement)[0]),
      ),
    );
  }
  cable(id, data, radius = 3.5, spacing = 7) {
    const center = resample(pathContours(data, 0.2)[0].points, 1.2);

    const edges = center.map((p, i) => {
      const a = center[Math.max(0, i - 1)],
        b = center[Math.min(center.length - 1, i + 1)];

      const angle = Math.atan2(b.y - a.y, b.x - a.x);

      const nx = -Math.sin(angle) * radius,
        ny = Math.cos(angle) * radius;

      return [
        [p.x + nx, p.y + ny],
        [p.x - nx, p.y - ny],
      ];
    });

    const outline = [
      ...edges.map((p) => p[0]),
      ...edges.toReversed().map((p) => p[1]),
    ];

    this.add(`${id}/paper`, outline, "fill", "paper", true);
    this.add(`${id}/outline`, outline, "stroke", "#000000", true);

    for (
      let i = Math.round(spacing / 1.2);
      i < edges.length - 2;
      i += Math.round(spacing / 1.2)
    )
      {this.add(`${id}/rib-${i}`, edges[i]);}
  }
  letters(id, text, face, options = {}) {
    for (const mark of studyLettering(text, face, {
      id,
      width: 1.65,
      ...options,
    }))
      {this.add(mark.id, mark.points, mark.kind, mark.color, mark.closed);}
  }
  star(id, x, y, size = 9) {
    this.ink(
      id,
      `M${x} ${y - size} C${x + 1} ${y - 1} ${x + 1} ${y - 1} ${x + size * 0.7} ${y} C${x + 1} ${y + 1} ${x + 1} ${y + 1} ${x} ${y + size} C${x - 1} ${y + 1} ${x - 1} ${y + 1} ${x - size * 0.7} ${y} C${x - 1} ${y - 1} ${x - 1} ${y - 1} ${x} ${y - size} Z`,
    );
  }
  finish() {
    return { width: 900, height: 990, marks: this.marks };
  }
}

function terminal(d, face = "wink", antenna = true) {
  if (antenna) {
    d.path("aerial", "M48 4 L42 -19 M81 5 L88 -8 L85 -22");
    d.oval("aerial-left", 42, -20, 3, 3, true);
    d.oval("aerial-right", 85, -23, 3, 3, true);
  }

  d.shape(
    "case",
    "M13 5 C42 -1 85 -3 108 6 L137 26 C145 35 141 83 138 105 C135 115 119 120 104 119 L19 106 C7 103 1 96 2 84 L3 23 C2 14 5 8 13 5 Z",
  );
  d.ink(
    "case-shadow",
    "M13 6 L31 22 C25 43 27 74 24 96 L17 105 C7 103 1 96 2 84 L3 23 C2 14 5 8 13 6 Z",
  );
  d.path("top-seam", "M15 6 C44 6 76 7 104 13 L126 27");
  d.cut("side-port", "M10 44 L21 47 L20 65 L9 62 Z");
  d.path("side-vents", "M8 78 L19 81 M8 86 L18 89", "stroke", "paper");
  d.shape(
    "bezel",
    "M41 18 C67 17 105 21 129 30 C137 34 136 53 135 68 L132 101 C131 111 125 115 113 114 L38 103 C28 101 24 97 25 86 L28 39 C28 26 31 20 41 18 Z",
  );
  d.ink(
    "screen",
    "M45 29 C67 27 104 31 121 37 C127 40 126 60 125 76 L123 96 C123 104 118 105 110 104 L43 95 C35 94 34 89 35 80 L37 44 C37 34 38 31 45 29 Z",
  );

  if (face === "cross") {
    d.cut(
      "display-cross",
      "M53 41 L70 57 L91 42 L103 55 L84 70 L104 89 L91 97 L72 81 L53 94 L43 81 L61 67 L43 51 Z",
    );
  } else if (face === "message") {
    d.letters(
      "screen-message",
      "AGENT\nFIRST",
      [
        [42, 33],
        [121, 41],
        [119, 101],
        [39, 92],
      ],
      { negative: true },
    );
  } else if (face === "wink") {
    d.cut(
      "eye-cross",
      "M48 43 L56 49 L64 43 L69 50 L61 56 L67 63 L61 68 L54 61 L47 66 L42 59 L49 54 L43 49 Z",
    );
    d.oval("eye-round", 101, 59, 6, 10, true, "paper", -0.1);
    d.path("smile", "M59 79 C72 93 91 95 105 80", "stroke", "paper");
  } else if (face === "happy") {
    d.path(
      "eyes",
      "M46 60 C48 47 59 46 64 61 M91 64 C94 51 104 52 109 66",
      "stroke",
      "paper",
    );
    d.cut("mouth", "M66 76 C78 79 88 81 99 77 C95 98 71 96 66 76 Z");
  } else if (face === "focused") {
    d.cut("left-eye", "M44 47 L67 55 L61 67 L47 62 Z");
    d.cut("right-eye", "M89 57 L112 53 L108 69 L92 70 Z");
    d.path("mouth", "M72 85 L87 87", "stroke", "paper");
  } else {
    d.oval("eye-left", 57, 57, 6, 10, true, "paper");
    d.oval("eye-right", 101, 63, 6, 10, true, "paper");
    d.path("smile", "M65 80 C73 89 89 92 99 82", "stroke", "paper");
  }

  d.oval("power", 118, 110, 1.8, 1.8, true);
}

function pointingHand(d) {
  d.shape(
    "mitten",
    "M5 36 C-1 29 -4 22 0 16 C2 13 6 13 10 16 L8 -9 C7 -19 17 -22 20 -13 L24 11 C31 6 37 12 36 17 C43 15 47 21 44 27 C48 34 40 43 34 46 L12 46 Z",
  );
  d.path("fingers", "M11 17 C22 14 28 21 29 27 M24 12 L27 18 M36 17 L35 24");
  d.ink("palm-shadow", "M2 25 C8 35 20 36 34 35 L34 46 L12 46 L5 36 Z");
  d.shape("cuff", "M10 44 L34 44 L35 52 L12 54 Z");
}

function boot(d, id, x, y, mirror = false) {
  d.group(id, { x, y, scale: 1, rotation: mirror ? -0.1 : 0.06 }, (b) => {
    const shape = mirror
      ? "M3 0 L21 0 L21 13 C35 13 45 19 45 27 C28 32 9 30 -1 27 C-4 18 -2 8 3 0 Z"
      : "M7 0 L25 1 C29 10 28 23 26 28 C11 32 -8 31 -20 26 C-20 15 -7 13 4 12 Z";

    b.shape("edge", shape);
    b.ink(
      "sole",
      mirror
        ? "M0 23 C16 27 32 26 44 23 L45 27 C28 32 9 30 -1 27 Z"
        : "M-20 23 C-8 26 10 27 27 24 L26 28 C11 32 -8 31 -20 26 Z",
    );
    b.path("seam", mirror ? "M22 14 L25 24" : "M3 13 L0 24");
  });
}

function companion() {
  const d = new RobotDrawing("agent-a");
  d.cable(
    "tail",
    "M111 171 C64 152 35 185 48 216 C55 236 78 228 73 212 C69 201 54 205 60 218",
    3,
    8,
  );
  d.cable("left-arm", "M110 145 C75 141 68 166 76 181", 4, 8);
  d.cable("raised-arm", "M199 141 C226 164 246 149 246 125", 4, 8);
  d.cable("leg-left", "M130 196 C132 208 130 216 122 220", 5, 7);
  d.cable("leg-right", "M168 198 C171 207 174 215 182 219", 5, 7);
  boot(d, "left-boot", 112, 219);
  boot(d, "right-boot", 176, 218, true);
  d.shape(
    "body",
    "M118 127 C142 120 175 126 190 139 L187 190 C187 204 176 212 158 209 L120 200 C111 198 107 190 108 181 L108 143 Z",
  );
  d.ink(
    "body-shadow",
    "M117 130 L120 187 C122 197 149 201 164 205 L158 209 L120 200 C111 198 107 190 108 181 L108 143 Z",
  );
  d.shape("chest", "M134 153 L175 161 L174 186 L133 178 Z");
  d.ink(
    "chest-bolt",
    "M154 157 L145 169 L153 170 L148 181 L163 167 L154 166 Z",
  );
  d.oval("button", 177, 198, 2.4, 2.4, true);
  d.shape(
    "hand-low",
    "M71 177 C83 174 90 181 91 188 C96 189 97 196 91 199 C84 209 72 202 69 194 C61 190 64 181 71 177 Z",
  );
  d.path("hand-low-fold", "M73 185 C79 184 84 188 83 194");
  d.group(
    "hand-one",
    { x: 231, y: 83, scale: 0.76, rotation: -0.13 },
    pointingHand,
  );
  d.group("head", { x: 76, y: 47, scale: 0.98, rotation: -0.1 }, (h) =>
    terminal(h, "wink"),
  );
  d.star("spark", 43, 92, 10);
  d.path("finger-rays", "M249 54 L251 44 M266 60 L274 54");
  d.letters("caption", "AGENT\nFIRST", [
    [32, 250],
    [268, 247],
    [266, 320],
    [34, 323],
  ]);

  return d.finish();
}

function courier() {
  const d = new RobotDrawing("agent-b");
  d.cable(
    "tail",
    "M105 145 C47 137 28 158 39 179 C48 198 71 175 56 166",
    3.3,
    8,
  );
  d.cable("left-leg", "M126 200 C113 211 111 232 98 247", 5, 7);
  d.cable(
    "right-leg",
    "M158 201 C173 204 185 204 187 216 C189 225 182 230 180 235",
    5,
    7,
  );
  boot(d, "left-boot", 78, 247);
  boot(d, "right-boot", 177, 230, true);
  d.shape("body", "M108 140 L161 139 L182 179 L166 214 L112 202 L99 162 Z");
  d.ink("body-side", "M108 140 L121 151 L122 198 L166 214 L112 202 L99 162 Z");
  d.cable("reach", "M174 147 C212 134 239 152 248 131", 4, 8);
  d.group("point", { x: 238, y: 93, scale: 0.7, rotation: 0.1 }, pointingHand);
  d.group("head", { x: 78, y: 43, scale: 0.86, rotation: -0.18 }, (h) =>
    terminal(h, "focused"),
  );
  d.shape(
    "sign",
    "M51 146 C111 153 166 160 220 164 L212 223 C156 218 98 205 43 206 Z",
  );
  d.ink(
    "sign-fold",
    "M51 146 L58 151 L51 200 L212 218 L212 223 C156 218 98 205 43 206 Z",
  );
  d.letters("sign-type", "AGENT\nFIRST", [
    [64, 151],
    [209, 167],
    [203, 216],
    [56, 200],
  ]);
  d.cable("near-arm", "M108 134 C91 127 73 128 65 144", 4, 8);
  d.shape(
    "sign-grip",
    "M53 141 C61 136 73 139 75 146 L72 163 C71 172 63 168 63 162 C57 167 51 163 53 157 C47 155 47 147 53 141 Z",
  );
  d.path("grip-crease", "M62 147 L61 158");
  d.star("spark", 229, 56, 9);
  d.path("stride", "M47 249 L28 252 M62 265 L45 270 M209 247 L226 242");

  return d.finish();
}

function orbit() {
  const d = new RobotDrawing("agent-c");
  d.cable(
    "orbit-back",
    "M67 113 C21 127 16 64 53 44 C95 20 253 41 267 111 C274 143 253 168 226 175",
    4,
    9,
  );
  d.group("head", { x: 52, y: 81, scale: 1.37, rotation: -0.17 }, (h) =>
    terminal(h, "cross", false),
  );
  d.shape("left-plug", "M39 114 L56 107 L61 129 L46 135 Z");
  d.ink("plug-shadow", "M39 114 L46 114 L52 132 L46 135 Z");
  d.cable(
    "orbit-front",
    "M47 128 C24 163 48 224 112 229 C179 239 238 208 244 175",
    4.5,
    9,
  );
  d.shape("plug-right", "M234 166 L253 173 L251 190 L231 185 Z");
  d.path("plug-collar", "M240 170 L237 187");
  d.path("aerial", "M123 66 L117 35 M164 70 L182 47");
  d.oval("aerial-tip", 117, 32, 4, 4, true);
  d.oval("aerial-tip-two", 184, 44, 3, 3, true);
  d.star("spark", 24, 212, 9);
  d.star("spark-top", 238, 42, 11);
  d.letters("caption", "AGENT\nFIRST", [
    [36, 241],
    [269, 231],
    [271, 310],
    [40, 322],
  ]);

  return d.finish();
}

function lifter() {
  const d = new RobotDrawing("agent-d");
  d.cable(
    "tail",
    "M182 222 C225 213 260 230 249 254 C240 273 217 262 225 249",
    3.5,
    8,
  );
  d.cable("arm-left", "M109 199 C59 202 39 170 52 133", 4.5, 8);
  d.cable("arm-right", "M198 200 C240 196 267 171 249 124", 4.5, 8);
  d.cable("leg-left", "M130 249 L119 273", 6, 7);
  d.cable("leg-right", "M171 250 L184 269", 6, 7);
  boot(d, "boot-left", 102, 272);
  boot(d, "boot-right", 178, 270, true);
  d.shape("torso", "M116 199 L183 201 L190 243 C178 263 131 264 112 244 Z");
  d.ink(
    "torso-shadow",
    "M116 199 L127 203 L125 238 C140 247 163 252 181 251 C163 266 124 258 112 244 Z",
  );
  d.oval("dial", 157, 236, 12, 11);
  d.path("dial-mark", "M157 232 L163 227");
  d.group("head", { x: 88, y: 124, scale: 0.88, rotation: 0.045 }, (h) =>
    terminal(h, "happy", false),
  );
  d.shape("placard", "M30 37 L260 27 L273 119 L40 133 Z");
  d.ink("placard-shadow", "M30 37 L38 43 L47 125 L273 112 L273 119 L40 133 Z");
  d.letters("sign-type", "AGENT\nFIRST", [
    [47, 41],
    [252, 32],
    [263, 117],
    [53, 127],
  ]);
  d.shape(
    "grip-left",
    "M44 119 C39 114 37 100 43 96 C47 93 51 97 52 104 C56 98 63 100 63 106 C71 101 76 106 73 113 C78 120 65 130 54 129 Z",
  );
  d.path("grip-left-fold", "M53 105 L54 117 M63 106 L63 116");
  d.shape(
    "grip-right",
    "M236 117 C231 112 230 101 236 99 C242 97 244 103 243 108 C249 98 255 101 256 107 C264 101 270 108 265 116 C267 126 251 133 243 126 Z",
  );
  d.path("grip-right-fold", "M244 109 L246 118 M256 108 L255 117");
  d.star("spark", 40, 239, 11);

  return d.finish();
}

function copilot() {
  const d = new RobotDrawing("agent-e");
  d.cable(
    "tail",
    "M101 213 C53 209 38 242 55 259 C69 272 86 254 73 248",
    3.5,
    8,
  );
  d.cable("arm-left", "M61 160 C27 158 23 183 37 201", 4, 7);
  d.cable("arm-right", "M236 165 C273 186 279 158 268 140", 4, 7);
  d.cable("leg-left", "M132 232 C136 251 123 262 115 275", 5, 7);
  d.cable("leg-right", "M181 235 C175 257 187 263 194 274", 5, 7);
  boot(d, "left-boot", 98, 276);
  boot(d, "right-boot", 189, 271, true);
  d.shape("body", "M111 204 L195 210 L193 239 C178 251 130 248 111 231 Z");
  d.ink(
    "body-shadow",
    "M111 204 L120 209 L121 229 C141 238 176 242 193 234 L193 239 C178 251 130 248 111 231 Z",
  );
  d.ink(
    "heart",
    "M148 223 C142 215 135 222 140 229 L151 240 L164 227 C169 216 156 213 152 223 Z",
  );
  d.group("head", { x: 46, y: 63, scale: 1.42, rotation: -0.055 }, (h) =>
    terminal(h, "message"),
  );
  d.group(
    "point",
    { x: 252, y: 109, scale: 0.72, rotation: -0.2 },
    pointingHand,
  );
  d.shape(
    "hand-left",
    "M30 195 C37 191 47 197 48 205 C53 211 49 219 43 218 C34 224 25 214 26 208 C20 202 24 197 30 195 Z",
  );
  d.path("hand-fold", "M33 201 C39 202 42 208 39 212");
  d.star("spark", 27, 91, 9);
  d.star("spark-two", 261, 266, 10);

  return d.finish();
}

function rolling() {
  const d = new RobotDrawing("agent-f");
  d.cable(
    "tail",
    "M165 126 C104 114 83 135 89 153 C99 176 130 151 115 138",
    3,
    8,
  );
  d.path("speed", "M42 123 L66 128 M31 138 L59 143 M38 158 L64 161");
  d.oval("wheel", 184, 224, 25, 34, true, "#000000", 0.22);
  d.oval("wheel-cut", 185, 224, 13, 23, true, "paper", 0.22);
  d.oval("hub", 185, 223, 5, 9, true, "#000000", 0.22);
  d.shape(
    "wheel-fork",
    "M173 176 L192 174 L203 208 L192 227 C188 230 183 224 187 220 L194 208 Z",
  );
  d.ink(
    "fork-shadow",
    "M180 175 L192 174 L203 208 L192 227 L190 222 L198 207 Z",
  );
  d.shape("torso", "M140 116 L199 128 L209 170 L180 198 L128 181 L121 149 Z");
  d.ink("torso-side", "M121 149 L138 156 L145 183 L180 198 L128 181 Z");
  d.path("body-panel", "M160 154 L188 160 L190 177 L162 170 Z");
  d.cable("back-arm", "M136 145 C108 161 110 185 129 195", 4, 7);
  d.shape(
    "fist",
    "M121 190 C131 183 144 193 143 202 C151 211 144 219 137 216 C125 222 114 208 118 199 Z",
  );
  d.path("fist-fold", "M129 195 C136 198 138 203 135 209");
  d.cable("front-arm", "M203 149 C226 157 251 140 248 120", 4, 8);
  d.group(
    "point",
    { x: 233, y: 85, scale: 0.72, rotation: -0.1 },
    pointingHand,
  );
  d.group("head", { x: 106, y: 39, scale: 0.91, rotation: 0.18 }, (h) =>
    terminal(h, "wink", false),
  );
  d.path("aerial", "M170 51 L179 29 L190 25");
  d.oval("aerial-tip", 192, 24, 3.5, 3.5, true);
  d.letters("caption", "AGENT\nFIRST", [
    [32, 241],
    [267, 256],
    [258, 324],
    [26, 307],
  ]);
  d.star("spark", 65, 213, 10);
  d.path("ground-flick", "M211 238 L231 234 M216 248 L241 246");

  return d.finish();
}

export const AGENT_STUDIES = [
  {
    id: "agent-a",
    letter: "A",
    label: "Cable companion",
    note: "A wink, a raised finger, and a compact little body.",
    build: companion,
  },
  {
    id: "agent-b",
    letter: "B",
    label: "On a mission",
    note: "Long strides, a determined face, and a hand-held sign.",
    build: courier,
  },
  {
    id: "agent-c",
    letter: "C",
    label: "Orbit terminal",
    note: "The closest to your reference: a big X screen and looping cables.",
    build: orbit,
  },
  {
    id: "agent-d",
    letter: "D",
    label: "Loud and clear",
    note: "A cheerful robot lifting the words above its head.",
    build: lifter,
  },
  {
    id: "agent-e",
    letter: "E",
    label: "Message mode",
    note: "The lettering becomes the screen, with a little heart below.",
    build: copilot,
  },
  {
    id: "agent-f",
    letter: "F",
    label: "Ready to roll",
    note: "A one-wheel character leaning into motion.",
    build: rolling,
  },
].map((study) => ({
  ...study,
  settings: {
    ...REAPER_SETTINGS,
    seed: `${study.id.toUpperCase()}-028`,
    grain: 1.2,
    textureScale: 2.4,
  },
}));
