import { curve, ellipse, transform } from "../engine/geometry.js";
import { random } from "../engine/random.js";
import { reaper } from "./reaper.js";
import { sink } from "./sink.js";
import { SINK_STUDIES } from "./sink-studies.js";
import { SINK_REFINEMENTS } from "./sink-refinements.js";
import { AGENT_STUDIES } from "./agent-studies.js";
import { CLOUD_STUDIES } from "./cloud-studies.js";
import { CLOUD_REFINEMENTS } from "./cloud-refinements.js";
import { CLOUD_B_STUDIES } from "./cloud-b-studies.js";
import {
  lettering,
  measureLettering,
  normalizeText,
} from "../engine/lettering.js";

class Drawing {
  constructor(id, placement = {}) {
    this.id = id;
    this.placement = placement;
    this.marks = [];
    this.n = 0;
  }
  add(points, options = {}) {
    const { fill = false, smooth = false, closed = false, ...rest } = options;
    const pts = smooth ? curve(points, { closed, tension: 0.8 }) : points;
    this.marks.push({
      id: `${this.id}/${this.n++}`,
      kind: fill ? "fill" : "stroke",
      points: transform(pts, this.placement),
      closed,
      ...rest,
      width: (rest.width ?? 3.2) * (this.placement.scale ?? 1),
    });

    return this;
  }
  line(points, width = 3.2, options = {}) {
    return this.add(points, { width, ...options });
  }
  flow(points, width = 3.2, options = {}) {
    return this.add(points, { width, smooth: true, ...options });
  }
  shape(points, { color = "paper", width = 3.2, smooth = true, ...rest } = {}) {
    this.add(points, { fill: true, smooth, closed: true, color, ...rest });
    this.add(points, { smooth, closed: true, width, ...rest });

    return this;
  }
  oval(x, y, rx, ry, { fill = false, width = 3.2, color, ...rest } = {}) {
    return this.add(ellipse(x, y, rx, ry), {
      closed: true,
      fill,
      width,
      ...(color ? { color } : {}),
      ...rest,
    });
  }
  dot(x, y, r = 3, options = {}) {
    return this.oval(x, y, r, r, { fill: true, ...options });
  }
  star(x, y, r = 16, options = {}) {
    return this.add(
      [
        [x, y - r],
        [x + r * 0.22, y - r * 0.18],
        [x + r * 0.68, y],
        [x + r * 0.2, y + r * 0.19],
        [x, y + r],
        [x - r * 0.21, y + r * 0.2],
        [x - r * 0.7, y],
        [x - r * 0.2, y - r * 0.2],
      ],
      { fill: true, ...options },
    );
  }
}

function robot(id, placement) {
  const d = new Drawing(id, placement);
  // The cord and antenna are drawn first; the body knocks them out where needed.
  d.flow(
    [
      [73, 192],
      [37, 218],
      [17, 271],
      [32, 313],
      [82, 326],
      [124, 307],
      [117, 289],
    ],
    4.5,
  );
  d.flow(
    [
      [74, 194],
      [40, 222],
      [23, 272],
      [37, 307],
      [83, 319],
      [117, 303],
      [111, 289],
    ],
    2,
  );

  for (let i = 0; i < 10; i++) {
    const a = (i / 9) * Math.PI;
    d.line(
      [
        [20 + (80 * i) / 9, 310 + Math.sin(a) * 15],
        [22 + (80 * i) / 9, 304 + Math.sin(a) * 15],
      ],
      1.5,
    );
  }

  d.flow(
    [
      [125, 55],
      [119, 28],
      [107, 4],
    ],
    2.5,
  );
  d.dot(107, 3, 4.5);
  d.line(
    [
      [164, 53],
      [174, 27],
      [170, 16],
      [187, 8],
    ],
    2.3,
  );
  d.dot(188, 7, 4);
  d.shape(
    [
      [88, 193],
      [112, 195],
      [111, 278],
      [93, 282],
    ],
    { width: 4, smooth: false },
  );
  d.shape(
    [
      [158, 193],
      [183, 192],
      [182, 276],
      [162, 278],
    ],
    { width: 4, smooth: false },
  );
  d.add(
    [
      [90, 198],
      [97, 199],
      [98, 273],
      [92, 276],
    ],
    { fill: true, tool: "wax" },
  );
  d.add(
    [
      [160, 197],
      [166, 198],
      [168, 272],
      [162, 275],
    ],
    { fill: true, tool: "wax" },
  );
  d.shape(
    [
      [92, 272],
      [116, 273],
      [128, 289],
      [125, 299],
      [73, 301],
      [66, 293],
      [76, 280],
    ],
    { width: 4 },
  );
  d.shape(
    [
      [162, 273],
      [183, 273],
      [204, 289],
      [204, 297],
      [151, 299],
      [146, 291],
    ],
    { width: 4 },
  );
  d.flow(
    [
      [72, 294],
      [97, 294],
      [124, 293],
    ],
    2,
  );
  d.flow(
    [
      [150, 292],
      [177, 292],
      [200, 292],
    ],
    2,
  );
  d.line(
    [
      [95, 280],
      [104, 285],
    ],
    2,
  );
  d.line(
    [
      [104, 278],
      [113, 283],
    ],
    2,
  );
  d.line(
    [
      [172, 280],
      [181, 285],
    ],
    2,
  );
  d.line(
    [
      [180, 278],
      [189, 284],
    ],
    2,
  );
  d.shape(
    [
      [87, 179],
      [114, 181],
      [120, 193],
      [115, 210],
      [87, 208],
      [81, 196],
    ],
    { width: 3.7 },
  );
  d.shape(
    [
      [154, 179],
      [183, 178],
      [191, 191],
      [185, 207],
      [156, 208],
      [150, 195],
    ],
    { width: 3.7 },
  );
  d.flow(
    [
      [84, 161],
      [59, 170],
      [57, 195],
      [72, 210],
    ],
    7,
  );
  d.shape(
    [
      [68, 204],
      [80, 207],
      [86, 218],
      [77, 226],
      [63, 219],
      [60, 210],
    ],
    { width: 3 },
  );
  d.flow(
    [
      [197, 153],
      [222, 169],
      [238, 152],
    ],
    7,
  );
  d.shape(
    [
      [232, 148],
      [238, 138],
      [248, 140],
      [251, 149],
      [242, 160],
      [235, 158],
    ],
    { width: 3 },
  );
  d.shape(
    [
      [71, 60],
      [101, 51],
      [191, 54],
      [208, 64],
      [209, 166],
      [198, 183],
      [93, 190],
      [72, 177],
    ],
    { width: 5 },
  );
  d.add(
    [
      [82, 64],
      [103, 57],
      [104, 182],
      [86, 184],
      [76, 176],
      [76, 70],
    ],
    { fill: true, tool: "wax", smooth: true },
  );
  d.shape(
    [
      [110, 68],
      [190, 68],
      [195, 76],
      [191, 157],
      [183, 169],
      [112, 163],
    ],
    { width: 7 },
  );
  d.flow(
    [
      [113, 167],
      [152, 174],
      [191, 169],
    ],
    3,
  );
  d.line(
    [
      [83, 80],
      [83, 121],
    ],
    3.5,
  );
  d.line(
    [
      [91, 78],
      [91, 121],
    ],
    3,
  );
  d.oval(88, 152, 6, 8, { width: 2.5 });
  d.oval(132, 111, 7, 10, { fill: true, color: "accent" });
  d.oval(174, 111, 7, 10, { fill: true, color: "accent" });
  d.dot(132, 111, 3);
  d.dot(174, 111, 3);
  d.flow(
    [
      [140, 137],
      [150, 142],
      [160, 140],
      [165, 134],
    ],
    3.5,
  );
  d.line(
    [
      [123, 128],
      [126, 130],
    ],
    2,
  );
  d.line(
    [
      [176, 129],
      [179, 127],
    ],
    2,
  );
  d.flow(
    [
      [242, 150],
      [244, 118],
      [257, 94],
    ],
    2.3,
  );
  d.shape(
    [
      [251, 107],
      [237, 100],
      [233, 88],
      [242, 90],
      [254, 104],
    ],
    { color: "accent", width: 2.2 },
  );
  d.shape(
    [
      [257, 91],
      [248, 83],
      [250, 75],
      [258, 77],
      [263, 68],
      [270, 73],
      [269, 81],
      [280, 82],
      [280, 90],
      [271, 94],
      [269, 103],
      [260, 101],
    ],
    { width: 2.4 },
  );
  d.dot(264, 86, 4.3);
  d.star(35, 91, 17);
  d.star(248, 222, 10);
  d.dot(226, 51, 2.5);
  d.dot(38, 153, 2);
  d.flow(
    [
      [24, 121],
      [17, 131],
      [19, 140],
    ],
    1.6,
  );

  return d.marks;
}

function sword(id, placement) {
  const d = new Drawing(id, placement);
  d.shape(
    [
      [139, 16],
      [109, 61],
      [111, 183],
      [126, 202],
      [154, 184],
      [158, 64],
    ],
    { width: 3.7, smooth: false },
  );
  d.add(
    [
      [139, 16],
      [140, 166],
      [154, 183],
      [158, 64],
    ],
    { fill: true, tool: "wax" },
  );
  d.line(
    [
      [130, 48],
      [123, 70],
      [126, 135],
    ],
    2.2,
  );
  d.line(
    [
      [124, 149],
      [125, 166],
    ],
    2,
  );
  d.shape(
    [
      [111, 206],
      [151, 205],
      [150, 274],
      [134, 289],
      [115, 275],
    ],
    { width: 3.7 },
  );

  for (let y = 217; y < 274; y += 12)
    {d.flow(
      [
        [115, y],
        [131, y + 3],
        [150, y - 1],
      ],
      2,
    );}

  d.oval(133, 282, 12, 13, { fill: true });
  d.oval(133, 281, 6, 6, { fill: true, color: "paper" });
  d.shape(
    [
      [97, 174],
      [92, 161],
      [84, 162],
      [80, 184],
      [73, 194],
      [74, 212],
      [87, 224],
      [102, 227],
      [159, 225],
      [178, 215],
      [183, 199],
      [172, 184],
      [169, 160],
      [159, 159],
      [154, 175],
    ],
    { width: 4 },
  );
  d.shape(
    [
      [99, 187],
      [151, 186],
      [166, 199],
      [157, 216],
      [104, 218],
      [88, 209],
      [87, 198],
    ],
    { width: 2.4 },
  );
  d.dot(110, 199, 4);
  d.dot(148, 198, 4);
  d.flow(
    [
      [121, 208],
      [129, 211],
      [136, 206],
    ],
    2.5,
  );
  d.star(76, 86, 13);
  d.star(187, 143, 19);
  d.dot(184, 91, 3);
  d.dot(83, 245, 2.5);
  d.flow(
    [
      [66, 172],
      [57, 161],
      [56, 150],
    ],
    2.4,
  );
  d.flow(
    [
      [192, 226],
      [202, 216],
      [204, 203],
    ],
    2.4,
  );
  d.shape(
    [
      [175, 40],
      [181, 30],
      [188, 35],
      [185, 44],
    ],
    { color: "accent", width: 1.5 },
  );

  return d.marks;
}

function moon(id, placement) {
  const d = new Drawing(id, placement);
  d.flow(
    [
      [144, 172],
      [143, 219],
      [135, 262],
    ],
    4.2,
  );
  d.shape(
    [
      [143, 229],
      [117, 206],
      [91, 209],
      [108, 230],
      [143, 239],
    ],
    { color: "accent", width: 2.5 },
  );
  d.line(
    [
      [104, 216],
      [141, 234],
    ],
    1.5,
  );
  d.shape(
    [
      [142, 209],
      [164, 187],
      [190, 187],
      [173, 211],
      [143, 218],
    ],
    { width: 2.5 },
  );
  d.line(
    [
      [149, 210],
      [176, 196],
    ],
    1.7,
  );
  d.shape(
    [
      [127, 256],
      [147, 255],
      [167, 247],
      [174, 255],
      [166, 281],
      [157, 295],
      [124, 297],
      [109, 278],
      [104, 252],
      [113, 247],
    ],
    { width: 3.5 },
  );
  d.add(
    [
      [110, 272],
      [123, 292],
      [154, 291],
      [166, 273],
      [159, 295],
      [124, 297],
    ],
    { fill: true, tool: "wax" },
  );
  d.flow(
    [
      [108, 260],
      [138, 265],
      [169, 258],
    ],
    2.3,
  );
  d.shape(
    [
      [130, 32],
      [157, 33],
      [186, 46],
      [206, 70],
      [211, 96],
      [205, 122],
      [189, 143],
      [165, 158],
      [139, 161],
      [111, 150],
      [90, 130],
      [84, 113],
      [93, 109],
      [105, 122],
      [127, 133],
      [151, 133],
      [169, 119],
      [175, 98],
      [168, 76],
      [151, 62],
      [130, 57],
      [119, 48],
      [122, 38],
    ],
    { width: 4.3 },
  );
  d.add(
    [
      [144, 36],
      [170, 41],
      [193, 60],
      [204, 81],
      [204, 103],
      [191, 133],
      [171, 149],
      [145, 154],
      [126, 150],
      [142, 161],
      [169, 157],
      [192, 141],
      [206, 121],
      [212, 96],
      [205, 70],
      [183, 46],
      [157, 34],
    ],
    { fill: true, smooth: true, tool: "wax" },
  );
  d.dot(151, 83, 4.1);
  d.flow(
    [
      [156, 95],
      [157, 100],
      [165, 101],
    ],
    2,
  );
  d.flow(
    [
      [136, 109],
      [146, 113],
      [154, 108],
    ],
    2.8,
  );
  d.line(
    [
      [129, 98],
      [132, 101],
    ],
    1.7,
  );
  d.star(88, 55, 19);
  d.star(213, 159, 15);
  d.star(57, 121, 9);
  d.dot(199, 26, 3);
  d.dot(75, 180, 3);
  d.oval(75, 88, 5, 7, { width: 2 });

  return d.marks;
}

function moth(id, placement) {
  const d = new Drawing(id, placement);
  d.shape(
    [
      [135, 140],
      [104, 104],
      [64, 84],
      [28, 84],
      [31, 129],
      [49, 166],
      [88, 182],
      [126, 165],
    ],
    { width: 3.5 },
  );
  d.shape(
    [
      [147, 141],
      [180, 103],
      [222, 84],
      [256, 89],
      [251, 132],
      [231, 164],
      [190, 181],
      [151, 166],
    ],
    { width: 3.5 },
  );
  d.shape(
    [
      [127, 166],
      [88, 183],
      [66, 214],
      [92, 233],
      [120, 231],
      [138, 196],
    ],
    { width: 3.7 },
  );
  d.shape(
    [
      [153, 165],
      [190, 181],
      [216, 212],
      [192, 235],
      [164, 229],
      [143, 197],
    ],
    { width: 3.7 },
  );
  d.add(
    [
      [29, 86],
      [40, 104],
      [50, 98],
      [62, 112],
      [71, 104],
      [83, 117],
      [92, 114],
      [107, 125],
      [105, 105],
      [66, 85],
    ],
    { fill: true, tool: "wax" },
  );
  d.add(
    [
      [254, 88],
      [243, 106],
      [235, 99],
      [222, 114],
      [213, 104],
      [202, 118],
      [190, 114],
      [178, 126],
      [181, 105],
      [221, 85],
    ],
    { fill: true, tool: "wax" },
  );
  d.flow(
    [
      [38, 126],
      [68, 155],
      [115, 160],
    ],
    2,
  );
  d.flow(
    [
      [247, 129],
      [214, 155],
      [164, 159],
    ],
    2,
  );
  d.oval(82, 137, 17, 12, { width: 3 });
  d.oval(202, 137, 17, 12, { width: 3 });
  d.oval(82, 137, 6, 10, { fill: true, color: "accent" });
  d.oval(202, 137, 6, 10, { fill: true, color: "accent" });
  d.dot(82, 137, 3.2);
  d.dot(202, 137, 3.2);
  d.add(
    [
      [71, 214],
      [86, 208],
      [94, 222],
      [107, 212],
      [116, 226],
      [92, 233],
    ],
    { fill: true },
  );
  d.add(
    [
      [169, 225],
      [178, 211],
      [191, 221],
      [202, 208],
      [214, 211],
      [192, 234],
    ],
    { fill: true },
  );
  d.shape(
    [
      [135, 129],
      [148, 128],
      [155, 151],
      [153, 181],
      [144, 210],
      [137, 208],
      [129, 180],
      [128, 150],
    ],
    { width: 3.3 },
  );

  for (let y = 150; y < 196; y += 10)
    {d.flow(
      [
        [131, y],
        [140, y + 3],
        [152, y],
      ],
      2.2,
    );}

  d.shape(
    [
      [129, 119],
      [133, 110],
      [146, 108],
      [154, 119],
      [151, 134],
      [134, 136],
    ],
    { width: 3 },
  );
  d.dot(136, 121, 2.2);
  d.dot(147, 121, 2.2);
  d.flow(
    [
      [133, 111],
      [123, 94],
      [123, 84],
    ],
    2.3,
  );
  d.dot(123, 83, 3);
  d.flow(
    [
      [148, 110],
      [157, 95],
      [165, 92],
    ],
    2.3,
  );
  d.dot(166, 92, 3);
  d.star(143, 46, 20);
  d.star(49, 240, 11);
  d.star(229, 247, 12);
  d.dot(57, 62, 3);
  d.dot(232, 60, 2);
  d.flow(
    [
      [104, 263],
      [141, 269],
      [178, 261],
    ],
    1.6,
  );

  return d.marks;
}

function flash(settings) {
  const marks = [
    ...lettering("ODD COMPANY", {
      id: "title",
      x: 450,
      y: 48,
      size: 52,
      width: 5.5,
      align: "center",
      seed: settings.seed,
    }),
    ...robot("robot", { x: 82, y: 147, scale: 1.05, rotation: -0.025 }),
    ...sword("sword", { x: 518, y: 145, scale: 1.1, rotation: 0.04 }),
    ...moon("moon", { x: 82, y: 540, scale: 1.05, rotation: 0.03 }),
    ...moth("moth", { x: 493, y: 536, scale: 1.1, rotation: -0.025 }),
    ...lettering("A FEW FRIENDS FROM THE MARGINS", {
      id: "caption",
      x: 450,
      y: 927,
      size: 15,
      width: 1.8,
      align: "center",
      tracking: 0.18,
      seed: settings.seed,
    }),
  ];

  return { width: 900, height: 980, marks };
}

function marksScene(settings) {
  const d = new Drawing("marks");

  const sections = [
    { x: 75, y: 140 },
    { x: 490, y: 140 },
    { x: 75, y: 520 },
    { x: 490, y: 520 },
  ];

  const keys = ["carbon", "wax", "graphite", "chisel"];
  sections.forEach(({ x, y }, i) => {
    const tool = keys[i],
      width = [4, 8, 3, 11][i];

    d.flow(
      [
        [x, y + 65],
        [x + 66, y + 20],
        [x + 160, y + 8],
        [x + 247, y + 22],
      ],
      width,
      { tool },
    );
    d.line(
      [
        [x + 206, y - 3],
        [x + 251, y + 21],
        [x + 215, y + 58],
      ],
      width,
      { tool },
    );
    const loop = [];

    for (let t = 0; t < Math.PI * 9; t += 0.1)
      {loop.push([
        x + 15 + t * 8.6 + Math.cos(t) * (20 + 6 * Math.sin(t * 0.32 + 1)),
        y +
          126 +
          Math.sin(t) * (31 + 7 * Math.sin(t * 0.22)) +
          6 * Math.sin(t * 0.31),
      ]);}

    d.line(loop, width * 0.65, { tool });

    const rng = random(`${settings.seed}/tool-study-scribble`),
      scribble = [];

    for (let j = 0; j < 24; j++) {
      const sy = y + 202 + j * 2.6;
      scribble.push(
        [x + 12 + rng() * 40, sy + rng() * 12],
        [x + 255 - rng() * 35, sy - 10 + rng() * 22],
      );
    }

    d.flow(scribble, width * 0.7, { tool });
    d.marks.push(
      ...lettering(
        ["CARBON LINER", "WAX PENCIL", "SOFT GRAPHITE", "WORN CHISEL"][i],
        {
          id: "tool-label" + i,
          x,
          y: y - 52,
          size: 18,
          width: 1.6,
          seed: settings.seed,
        },
      ),
    );
  });
  d.marks.push(
    ...lettering("THE FOUR TOOLS", {
      id: "heading",
      x: 450,
      y: 39,
      size: 34,
      width: 4,
      align: "center",
      seed: settings.seed,
    }),
  );

  return { width: 900, height: 980, marks: d.marks };
}

function typeScene(settings, text = "STAY A LITTLE\nSTRANGE.") {
  const d = new Drawing("type");

  const normalized = normalizeText(text).slice(0, 160),
    lines = normalized.split("\n").slice(0, 5);

  const max = Math.max(...measureLettering(lines.join("\n"), 1, 0.16), 1);
  const size = Math.min(120, 720 / max, 520 / (lines.length * 1.45));
  const top = 385 - (lines.length * size * 1.45) / 2;
  d.marks.push(
    ...lettering(lines.join("\n"), {
      id: "main",
      x: 450,
      y: top,
      size,
      width: size * 0.095,
      tracking: 0.16,
      align: "center",
      seed: settings.seed,
    }),
  );
  d.flow(
    [
      [172, 610],
      [345, 625],
      [561, 615],
      [729, 591],
    ],
    8,
  );
  d.flow(
    [
      [213, 638],
      [421, 647],
      [617, 626],
    ],
    2.7,
  );
  d.star(130, 176, 25);
  d.star(762, 535, 22);
  d.dot(775, 185, 5);
  d.dot(115, 565, 3);
  d.marks.push(
    ...lettering("MADE OF LITTLE IMPERFECTIONS", {
      id: "caption",
      x: 450,
      y: 746,
      size: 20,
      width: 2.1,
      align: "center",
      seed: settings.seed,
    }),
   ...lettering("ABCDEFGHIJKLMNOPQRSTUVWXYZ\n0123456789 & ! ?", {
      id: "alphabet",
      x: 450,
      y: 846,
      size: 22,
      width: 2,
      align: "center",
      seed: settings.seed,
      tracking: 0.22,
    }));

  return { width: 900, height: 980, marks: d.marks };
}

function creature(settings) {
  const d = new Drawing("creature"),
    rng = random(`${settings.seed}/creature`);

  d.marks.push(
    ...lettering("NIGHT SHIFT", {
      id: "heading",
      x: 450,
      y: 50,
      size: 52,
      width: 5.5,
      align: "center",
      seed: settings.seed,
    }),
  );
  d.shape(
    [
      [250, 347],
      [241, 198],
      [358, 283],
    ],
    { width: 5, smooth: false },
  );
  d.add(
    [
      [250, 332],
      [250, 217],
      [338, 291],
    ],
    { fill: true, tool: "wax" },
  );
  d.shape(
    [
      [545, 279],
      [661, 204],
      [641, 350],
    ],
    { width: 5, smooth: false },
  );
  d.add(
    [
      [565, 284],
      [650, 220],
      [633, 337],
    ],
    { fill: true, tool: "wax" },
  );
  d.shape(
    [
      [250, 345],
      [318, 278],
      [435, 258],
      [555, 283],
      [645, 356],
      [688, 486],
      [688, 635],
      [644, 775],
      [530, 825],
      [365, 817],
      [234, 748],
      [201, 607],
      [211, 463],
    ],
    { width: 6 },
  );

  // Contour hatching follows the volume. It is laid down as individual gestures.
  for (let i = 0; i < 210; i++) {
    const angle = rng() * Math.PI * 2,
      r = 0.78 + rng() * 0.2;

    const x = 448 + Math.cos(angle) * 224 * r,
      y = 543 + Math.sin(angle) * 269 * r;

    const len = 15 + rng() * 40;
    d.flow(
      [
        [x, y],
        [x - Math.sin(angle) * len * 0.6 - 4, y + Math.cos(angle) * len * 0.6],
        [x - Math.sin(angle) * len, y + Math.cos(angle) * len],
      ],
      0.8 + rng() * 1.4,
      { tool: "graphite", pressure: 0.7 + rng() * 0.8 },
    );
  }

  for (let i = 0; i < 55; i++) {
    const y = 400 + i * 6.6;
    const x = 225 + Math.abs(y - 560) * 0.08 + rng() * 26;
    d.flow(
      [
        [x + 20, y - 10],
        [x, y + 11],
        [x - 3, y + 26],
      ],
      1.4,
      { tool: "carbon" },
    );
  }

  d.shape(
    [
      [282, 385],
      [297, 347],
      [337, 336],
      [376, 350],
      [391, 387],
      [377, 424],
      [337, 437],
      [297, 421],
    ],
    { color: "accent", width: 4.5 },
  );
  d.shape(
    [
      [507, 382],
      [521, 348],
      [557, 345],
      [586, 365],
      [594, 403],
      [569, 430],
      [532, 426],
      [511, 408],
    ],
    { color: "accent", width: 4.5 },
  );
  d.oval(341, 391, 11, 17, { fill: true });
  d.dot(345, 386, 3, { color: "paper" });
  d.oval(548, 394, 10, 16, { fill: true });
  d.dot(552, 389, 3, { color: "paper" });
  d.shape(
    [
      [300, 537],
      [342, 487],
      [421, 472],
      [508, 484],
      [580, 535],
      [609, 624],
      [585, 704],
      [526, 749],
      [434, 761],
      [351, 731],
      [294, 670],
      [279, 600],
    ],
    { color: "#171915", width: 5 },
  );

  for (let i = 0; i < 9; i++) {
    const x = 312 + i * 30,
      y = 506 + Math.abs(x - 435) * 0.23;

    d.add(
      [
        [x, y],
        [x + 11, y + 51 + (i % 3) * 8],
        [x + 25, y - 3],
      ],
      { fill: true, color: "accent" },
    );
  }

  for (let i = 0; i < 7; i++) {
    const x = 332 + i * 31,
      y = 739 - Math.abs(x - 435) * 0.23;

    d.add(
      [
        [x, y],
        [x + 12, y - 43 - (i % 2) * 13],
        [x + 25, y + 3],
      ],
      { fill: true, color: "paper" },
    );
  }

  d.shape(
    [
      [393, 696],
      [424, 670],
      [456, 684],
      [479, 663],
      [513, 685],
      [523, 731],
      [479, 750],
      [427, 748],
    ],
    { color: "accent", width: 3 },
  );
  d.flow(
    [
      [454, 694],
      [458, 724],
    ],
    2,
  );
  d.star(147, 326, 19);
  d.star(752, 690, 24);
  d.star(709, 262, 12);
  d.dot(736, 389, 3);
  d.dot(157, 729, 4);
  d.marks.push(
    ...lettering("BIG FEELINGS. SMALL MONSTER.", {
      id: "caption",
      x: 450,
      y: 909,
      size: 22,
      width: 2.3,
      align: "center",
      seed: settings.seed,
    }),
  );

  return { width: 900, height: 980, marks: d.marks };
}

export const SCENES = {
  ...Object.fromEntries(
    [...CLOUD_STUDIES, ...CLOUD_REFINEMENTS, ...CLOUD_B_STUDIES].map(
      (study) => [
        study.id,
        {
          label: `Cloud ${study.id.startsWith("cloud-b") ? "B" : ""}${study.letter}`,
          note: study.label,
          build: study.build,
          settings: study.settings,
        },
      ],
    ),
  ),
  ...Object.fromEntries(
    [...AGENT_STUDIES, ...SINK_STUDIES, ...SINK_REFINEMENTS].map((study) => [
      study.id,
      {
        label: `${study.id.startsWith("agent") ? "Agent" : "Sink"} ${study.letter}`,
        note: study.label,
        build: study.build,
        settings: study.settings,
      },
    ]),
  ),
  sink: {
    label: "Kitchen sink",
    note: "Every feature you need · one ink · running water",
    build: sink,
  },
  reaper: {
    label: "Reaper",
    note: "One ink · one pen weight · no hatching",
    build: reaper,
  },
  flash: {
    label: "Flash sheet",
    note: "Contour, weight & little characters",
    build: flash,
  },
  lettering: {
    label: "Lettering",
    note: "Letters built from pen gestures",
    build: typeScene,
  },
  marks: {
    label: "Tool study",
    note: "Four tools, the same gestures",
    build: marksScene,
  },
  creature: {
    label: "Creature",
    note: "Contour hatching & black masses",
    build: creature,
  },
  freehand: {
    label: "Draw freely",
    note: "Your hand, our dry-media tools",
    build: () => ({ width: 900, height: 980, marks: [] }),
  },
};

export function makeScene(name, settings, text) {
  if (!SCENES[name]) {throw new Error(`Unknown scene: ${name}`);}

  return SCENES[name].build(settings, text);
}
