import { pathContours } from "../engine/svg-path.js";
import { hash, noise1 } from "../engine/random.js";
import { DEFAULT_EYES, eyeMarks } from "./agent-eyes.js";

export const HEAD_SIZE = 640;

export const HEAD_REST = { yaw: 24, pitch: -12 };

export const HEAD_LIMITS = { yaw: 62, pitch: 42 };

const FRONT = [
  [
    [-66, -77],
    [-34, -91],
    [49, -89],
    [73, -69],
  ],
  [
    [73, -69],
    [87, -47],
    [81, 45],
    [66, 68],
  ],
  [
    [66, 68],
    [41, 80],
    [-39, 75],
    [-66, 61],
  ],
  [
    [-66, 61],
    [-80, 39],
    [-80, -47],
    [-66, -77],
  ],
];

const BACK = [
  [
    [-54, -55],
    [-25, -66],
    [36, -66],
    [54, -53],
  ],
  [
    [54, -53],
    [65, -30],
    [62, 28],
    [51, 48],
  ],
  [
    [51, 48],
    [26, 61],
    [-32, 59],
    [-52, 47],
  ],
  [
    [-52, 47],
    [-63, 27],
    [-64, -36],
    [-54, -55],
  ],
];

const NORMALS = [
  [0, -1, 0],
  [1, 0, 0],
  [0, 1, 0],
  [-1, 0, 0],
];

const cubic = (p, t) =>
  [0, 1].map(
    (k) =>
      (1 - t) ** 3 * p[0][k] +
      3 * (1 - t) ** 2 * t * p[1][k] +
      3 * (1 - t) * t ** 2 * p[2][k] +
      t ** 3 * p[3][k],
  );

const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

const ring = (curves, z) =>
  curves.flatMap((points) =>
    Array.from({ length: 30 }, (_, i) => [...cubic(points, i / 30), z]),
  );

const sidePoint = (side, [u, v]) => {
  const point = lerp(
    [...cubic(BACK[side], v), -70],
    [...cubic(FRONT[side], v), 49],
    u,
  );

  const bow = Math.sin(Math.PI * u);

  return [point[0] * (1 + bow * 0.035), point[1] * (1 + bow * 0.028), point[2]];
};

function line(id, points, color = "ink", closed = false, kind = "stroke") {
  return { id, points, color, closed, kind };
}

function paths(id, data, map, kind = "stroke", color = "ink") {
  return pathContours(data, 1.3).map((contour, i) =>
    line(`${id}/${i}`, contour.points.map(map), color, contour.closed, kind),
  );
}

function shape(id, points, color = "paper", outline = true) {
  return [
    line(`${id}/fill`, points, color, true, "fill"),
    ...(outline ? [line(`${id}/edge`, points, "ink", true)] : []),
  ];
}

function pathShape(id, data, map, color = "paper", outline = true) {
  return pathContours(data, 1.3).flatMap((contour, i) =>
    shape(`${id}/${i}`, contour.points.map(map), color, outline),
  );
}

const flat =
  (z) =>
  ([x, y]) => [x, y, z];

function buildModel() {
  const cable = [
    ...pathShape(
      "cable",
      "M-48 -35 C-66 -40 -76 -59 -96 -55 C-126 -48 -126 -12 -105 1 C-86 13 -86 26 -100 34 C-120 46 -109 68 -91 66 C-73 65 -67 51 -54 48 L-55 40 C-72 40 -80 57 -94 57 C-108 57 -108 44 -97 40 C-75 30 -74 7 -99 -7 C-116 -17 -116 -43 -96 -47 C-78 -50 -70 -29 -51 -27 Z",
      flat(-80),
    ),
    ...paths(
      "cable/ribs",
      "M-72 -48 L-78 -42 M-94 -55 L-94 -47 M-112 -46 L-107 -39 M-120 -29 L-111 -28 M-115 -12 L-108 -17 M-99 4 L-93 -3 M-89 16 L-80 14 M-92 32 L-86 37 M-109 42 L-102 47 M-107 59 L-100 54 M-88 64 L-91 57 M-73 54 L-78 49",
      flat(-79),
    ),
  ];

  const surfaces = FRONT.map((_, side) => {
    const boundary = [
      ...Array.from({ length: 31 }, (_, i) => sidePoint(side, [0, i / 30])),
      ...Array.from({ length: 16 }, (_, i) => sidePoint(side, [i / 15, 1])),
      ...Array.from({ length: 31 }, (_, i) => sidePoint(side, [1, 1 - i / 30])),
      ...Array.from({ length: 16 }, (_, i) => sidePoint(side, [1 - i / 15, 0])),
    ];

    const map = ([u, v]) =>
      sidePoint(side, [u / 100, side === 3 ? 1 - v / 100 : v / 100]);

    const marks = shape(
      `shell-${side}`,
      boundary,
      side === 2 ? "ink" : "paper",
    );

    if (side === 0) {
      marks.push(...paths("top/rear-seam", "M15 12 C17 35 14 67 18 88", map), ...paths(
          "top/shadow",
          "M85 0 L100 0 L100 100 L87 100 C95 65 89 28 85 0 Z",
          map,
          "fill",
        ));
    }

    if (side === 1 || side === 3) {
      marks.push(
        ...paths(
          `side-${side}/shadow`,
          "M0 0 L11 0 C21 28 18 74 8 100 L0 100 Z",
          map,
          "fill",
        ),
       ...pathShape(
          `side-${side}/panel`,
          "M29 17 L69 20 L70 49 L29 46 Z",
          map,
        ), ...paths(`side-${side}/panel-dot`, "M35 25 L36 25 M63 42 L64 42", map));

      for (let i = 0; i < 3; i++) {
        const v = 60 + i * 10;
        marks.push(
          ...paths(
            `side-${side}/vent-${i}`,
            `M32 ${v} L72 ${v + 2} L72 ${v + 7} L31 ${v + 5} Z`,
            map,
            "fill",
          ),
        );
      }
    }

    if (side === 2) {
      marks.push(
        ...paths(
          "under/vents",
          "M35 24 L67 24 L67 32 L35 32 Z M36 48 L69 48 L69 56 L36 56 Z M37 72 L67 72 L67 80 L37 80 Z",
          map,
          "fill",
          "paper",
        ),
      );
    }

    return {
      id: `shell-${side}`,
      normal: NORMALS[side],
      center: sidePoint(side, [0.5, 0.5]),
      marks,
    };
  });

  const face = [
    ...shape("front/body", ring(FRONT, 49)),
    ...paths(
      "front/hood",
      "M-70 -78 C-31 -94 48 -90 78 -70 C86 -62 88 -52 84 -40 C41 -60 -34 -64 -79 -43 C-81 -57 -78 -70 -70 -78 Z",
      flat(58),
      "fill",
    ),
    ...pathShape(
      "front/bezel",
      "M-52 -42 C-22 -51 34 -48 57 -37 C65 -28 64 15 61 39 C59 55 55 62 43 65 C15 70 -26 65 -49 60 C-61 56 -65 46 -63 28 L-62 -18 C-61 -29 -59 -37 -52 -42 Z",
      flat(58),
    ),
    ...paths(
      "front/screen",
      "M-47 -32 C-19 -40 26 -37 49 -29 C54 -17 54 14 52 33 C50 46 47 53 38 55 C11 59 -22 55 -43 51 C-52 47 -54 41 -53 27 L-53 -13 C-53 -23 -52 -28 -47 -32 Z",
      flat(59),
      "fill",
    ),
    ...paths("front/power", "M62 55 L63 55", flat(59)),
  ];

  surfaces.push({
    id: "front",
    normal: [0, 0, 1],
    center: [0, 0, 60],
    marks: face,
  });

  for (const mark of [
    ...cable,
    ...surfaces.flatMap((surface) => surface.marks),
  ]) {
    const seed = hash(mark.id.replace(/\/(fill|edge)$/, ""));
    mark.points = mark.points.map(([x, y, z]) => [
      x + noise1(y / 11 + z / 27, seed) * 0.32,
      y + noise1(x / 14 + z / 31, seed + 1) * 0.28,
      z,
    ]);
  }

  return { cable, surfaces };
}

export const HEAD_MODEL = buildModel();

export function headTransform(yaw, pitch) {
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch))
    {throw new Error("Head angles must be finite");}

  const y = (Math.max(-70, Math.min(70, yaw)) * Math.PI) / 180;
  const p = (Math.max(-50, Math.min(50, pitch)) * Math.PI) / 180;

  return ([x, fy, z]) => {
    const rx = x * Math.cos(y) + z * Math.sin(y);
    const rz = -x * Math.sin(y) + z * Math.cos(y);

    return [
      rx,
      fy * Math.cos(p) - rz * Math.sin(p),
      fy * Math.sin(p) + rz * Math.cos(p),
    ];
  };
}

export function headScene(
  yaw = HEAD_REST.yaw,
  pitch = HEAD_REST.pitch,
  eyes = DEFAULT_EYES,
  eyePose = {},
) {
  const displayEyes = eyeMarks(eyes, eyePose);
  const rotate = headTransform(yaw, pitch);

  const project = (point) => {
    const [x, y, z] = rotate(point);
    const perspective = 780 / (780 - z);

    return [
      HEAD_SIZE / 2 + x * 2.05 * perspective,
      HEAD_SIZE / 2 + y * 2.05 * perspective,
    ];
  };

  const surfaces = HEAD_MODEL.surfaces
    .filter((surface) => rotate(surface.normal)[2] > 0.018)
    .sort((a, b) => rotate(a.center)[2] - rotate(b.center)[2]);

  return {
    width: HEAD_SIZE,
    height: HEAD_SIZE,
    surfaces: surfaces.map((surface) => surface.id),
    marks: [
      ...HEAD_MODEL.cable,
      ...surfaces.flatMap((surface) =>
        surface.id === "front"
          ? [...surface.marks, ...displayEyes]
          : surface.marks,
      ),
    ].map((mark) => ({
      ...mark,
      points: mark.points.map(project),
      width: 4.7,
      uniform: true,
      tool: mark.kind === "fill" ? "wax" : "carbon",
    })),
  };
}
