import { pathContours } from "../engine/svg-path.js";
import { curve, ellipse, transform } from "../engine/geometry.js";
import { REAPER_PATHS } from "./reaper-paths.js";
import { reaperLettering } from "./reaper-lettering.js";

const SOURCE = Object.fromEntries(
  Object.entries(REAPER_PATHS).map(([key, d]) => [key, pathContours(d, 0.38)]),
);

const SCALE = 900 / 262;

export const REAPER_LINE_WIDTH = 1.35 * SCALE;

export const REAPER_SETTINGS = Object.freeze({
  seed: "REAPER-028",
  tool: "carbon",
  width: 1,
  pressure: 1,
  grain: 0.85,
  wobble: 1.05,
  paper: "ivory",
  ink: "#000000",
  accent: "#000000",
});

/** One ink, one pen weight. Only structural contours and selected black masses.
 * No hatching, decorative scratches, woodgrain, or fine secondary lines.
 */
export function reaper() {
  const marks = [];

  const put = (
    id,
    points,
    { kind = "stroke", color = "#000000", closed = false, smooth = false } = {},
  ) => {
    marks.push({
      id: `reaper/${id}`,
      kind,
      points: transform(
        smooth ? curve(points, { closed, tension: 0.72 }) : points,
        { scale: SCALE },
      ),
      closed,
      width: REAPER_LINE_WIDTH,
      tool: kind === "fill" ? "wax" : "carbon",
      color,
      ...(kind === "stroke" ? { uniform: true } : {}),
    });
  };

  const fill = (id, points, color = "#000000", smooth = true) =>
    put(id, points, { kind: "fill", color, closed: true, smooth });

  const line = (id, points) => put(id, points, { smooth: true });

  const source = (id, index, sub = 0, options = {}) =>
    put(id, SOURCE[index][sub].points, {
      closed: SOURCE[index][sub].closed,
      ...options,
    });

  const shape = (id, index, sub = 0) => {
    source(`${id}/fill`, index, sub, { kind: "fill", color: "paper" });
    source(`${id}/edge`, index, sub);
  };

  shape("robe", 1, 1);
  fill("hood/left-dark", [
    [109, 37],
    [96, 54],
    [87, 76],
    [83, 99],
    [85, 116],
    [88, 120],
    [92, 111],
    [92, 89],
    [98, 64],
    [114, 39],
  ]);
  line("hood/lip", [
    [96, 105],
    [101, 118],
    [111, 132],
    [121, 143],
  ]);

  // Solid shadows carry the volume without tonal shading.
  fill("robe/elbow-shadow", [
    [79, 196],
    [80, 210],
    [86, 220],
    [93, 223],
    [90, 217],
    [87, 209],
    [87, 200],
    [95, 190],
    [89, 194],
    [84, 198],
  ]);
  fill("robe/under-sleeve", [
    [100, 232],
    [108, 243],
    [116, 247],
    [125, 246],
    [117, 243],
    [109, 237],
    [104, 231],
  ]);
  fill("robe/right-fold-shadow", [
    [180.8, 177],
    [183, 184],
    [186, 196],
    [191, 203],
    [194, 219],
    [201, 226],
    [202, 229],
    [203, 225],
    [200, 211],
    [195, 198],
    [189, 187],
  ]);
  const robeOutline = SOURCE[1][1].points;
  const hemStart = robeOutline.findIndex(([x, y]) => x > 218.98 && y > 282.7);

  const hemEnd = robeOutline.findIndex(
    ([x, y], index) => index > hemStart && x < 130 && y < 257,
  );

  fill(
    "robe/hem-shadow",
    [
      ...curve(
        [
          robeOutline[hemEnd],
          [125, 269],
          [134, 278],
          [150, 279],
          [173, 274],
          [189, 274],
          [204, 280],
          robeOutline[hemStart],
        ],
        { tension: 0.72 },
      ),
      ...robeOutline.slice(hemStart + 1, hemEnd + 1),
    ],
    "#000000",
    false,
  );

  const folds = [
    [
      "elbow",
      [
        [106, 164],
        [112, 169],
        [114, 175],
        [113, 183],
      ],
    ],
    [
      "elbow-join",
      [
        [88, 193],
        [97, 189],
        [103, 188],
        [106, 190],
      ],
    ],
    [
      "sleeve-top",
      [
        [98, 203],
        [105, 190],
        [112, 186],
        [118, 188],
        [121, 192],
      ],
    ],
    [
      "sleeve-bottom",
      [
        [113, 225],
        [118, 235],
        [129, 249],
        [140, 258],
        [146, 260],
      ],
    ],
    [
      "sleeve-join",
      [
        [115.9, 248.4],
        [121.6, 248.1],
        [127.3, 246.8],
      ],
    ],
    [
      "cuff",
      [
        [121, 190],
        [125, 182],
        [132, 178],
        [139, 183],
        [146, 197],
        [153, 219],
        [160, 247],
        [162, 263],
        [158, 272],
        [152, 269],
        [145, 260],
      ],
    ],
    [
      "shoulder",
      [
        [170, 152],
        [177, 166],
        [183, 184],
        [186, 196],
      ],
    ],
    [
      "right-sleeve",
      [
        [186, 196],
        [191, 203],
        [194, 219],
        [201, 226],
        [207, 241],
      ],
    ],
    [
      "right-cuff",
      [
        [196, 157],
        [192, 163],
        [192, 174],
      ],
    ],
  ];

  for (const [id, points] of folds) {line(`robe/${id}`, points);}

  source("hood/deep", 2, 0, { kind: "fill" });
  source("cuff/left-deep", 5, 0, { kind: "fill" });
  source("cuff/right-deep", 7, 0, { kind: "fill" });

  // Forged blade, plain wooden shaft, and a single structural end-cap line.
  source("scythe/silhouette", 11, 0, { kind: "fill" });
  source("scythe/outer-edge", 11, 0);
  shape("scythe/blade", 10, 0);
  shape("scythe/plug", 9, 0);
  shape("scythe/wood", 8, 0);
  line("scythe/butt", [
    [239, 257],
    [239, 254],
    [242, 251],
    [244, 250],
  ]);

  shape("hand/grip", 18, 0);
  source("hand/gap-a", 19, 0, { kind: "fill" });
  source("hand/gap-b", 20, 0, { kind: "fill" });
  shape("hand/wrist-left", 26, 0);
  source("hand/forearm", 21, 0, { kind: "fill", color: "paper" });
  source("hand/forearm-edge", 21, 0);
  source("hand/forearm-slot", 21, 1, { kind: "fill" });
  source("hand/wrist-right", 27, 0, { kind: "fill", color: "paper" });
  const palm = SOURCE[17][0].points;

  const outerStart = palm.findIndex(
    (p) => p[0] < 202.4 && p[1] < 102.7 && p[1] > 101.5,
  );

  put("hand/horns-paper", palm.slice(outerStart), {
    kind: "fill",
    color: "paper",
    closed: true,
  });
  source("hand/horns-line", 17, 0);
  line("hand/horns-middle", [
    [207, 95],
    [209, 102],
    [211, 107],
    [214, 106],
    [213.4, 97],
    [213, 93],
  ]);

  fill(
    "skull/paper",
    [
      [108.3, 64],
      [125, 60.6],
      [143, 57],
      [156, 54.5],
      [162, 66],
      [165, 77],
      [164, 87],
      [162, 97],
      [164, 109],
      [162, 113],
      [152, 115],
      [140, 113],
      [132, 109],
      [126, 96],
      [120, 96],
      [114, 92],
      [110, 80],
    ],
    "paper",
  );
  line("skull/left-edge", [
    [108.4, 65],
    [110, 80],
    [114, 91],
    [120, 95],
    [126, 95],
  ]);
  line("skull/jaw", [
    [126, 97],
    [130, 106],
    [134, 111],
    [145, 114],
    [156, 115],
    [162, 113],
  ]);
  source("skull/left-eye", 40, 2, { kind: "fill" });
  fill(
    "skull/right-eye",
    ellipse(159.5, 75.7, 4.8, 12, -0.18),
    "#000000",
    false,
  );
  source("skull/nose", 40, 0, { kind: "fill" });
  fill("skull/cheek", [
    [130, 96],
    [134, 98],
    [137, 103],
    [137, 108],
    [135, 109],
    [132, 104],
  ]);
  line("skull/teeth-seam", [
    [136, 101.5],
    [144, 102.5],
    [152, 102],
    [162, 100],
  ]);

  for (const [i, x] of [137.5, 145.3, 152.2, 158.5].entries()) {
    const y = 102 - (x - 145) * 0.13;
    line(`skull/tooth-${i}`, [
      [x, y],
      [x + 1.2, y - 4.7],
      [x + 3.5, y - 5.3],
      [x + 5.9, y - 1],
      [x + 6.4, y + 1.8],
      [x + 4.7, y + 5],
      [x + 2.4, y + 4.9],
      [x, y],
    ]);
  }

  fill("cap/dark-panel", [
    [108.5, 63.6],
    [110, 51],
    [116, 41],
    [126, 37],
    [135, 37],
    [139, 40],
    [135, 52],
    [131, 57],
    [122, 61],
  ]);
  source("cap/cloud", 65, 0, { kind: "fill", color: "paper" });
  fill(
    "cap/front",
    [
      [124.8, 60.7],
      [133, 56.5],
      [137, 47],
      [139.5, 38],
      [146, 32],
      [154, 29.5],
      [162, 31],
      [168, 37],
      [171.5, 44.5],
      [170, 50.5],
      [166, 53],
      [145, 57.2],
    ],
    "paper",
  );
  line("cap/front-outline", [
    [124.8, 60.7],
    [133, 56.5],
    [137, 47],
    [139.5, 38],
    [146, 32],
    [154, 29.5],
    [162, 31],
    [168, 37],
    [171.5, 44.5],
    [170, 50.5],
    [166, 53],
    [145, 57.2],
    [125, 60.7],
  ]);
  line("cap/panel-seam", [
    [144, 56],
    [146.5, 50],
    [147.3, 43],
    [150.3, 39],
    [156, 38.4],
    [161, 41],
    [164, 46],
    [162, 52.5],
  ]);
  fill("cap/underbill", [
    [125, 61],
    [137, 57],
    [149, 54.5],
    [168, 50.5],
    [166, 53],
    [151, 56],
    [138, 58.7],
  ]);

  const figure = marks.map((mark) => ({
    ...mark,
    points: transform(mark.points, { x: 6, y: 0, scale: 0.88 }),
  }));

  return {
    width: 900,
    height: 1113,
    marks: [...figure, ...reaperLettering(REAPER_LINE_WIDTH)],
  };
}
