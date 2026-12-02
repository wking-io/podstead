import { SinkDrawing, SINK_STUDIES } from "./sink-studies.js";
import { pathContours } from "../engine/svg-path.js";

const BASE = SINK_STUDIES.find((study) => study.id === "sink-d");

const D = BASE.build();

const B = SINK_STUDIES.find((study) => study.id === "sink-b").build();

const WIDTH = 1.55;

const MOUNT = [207, 117];

const PROFILES = {
  straight: {
    neck: "M-7 -1 L-9 -25 C-19 -31 -29 -36 -41 -41 L-48 -44 C-53 -45 -55 -41 -55 -35 L-55 -29 C-58 -26 -64 -28 -64 -32 L-63 -47 C-62 -54 -57 -58 -50 -56 C-35 -52 -17 -44 -2 -36 C5 -32 8 -27 8 -17 L9 3 C4 6 -2 3 -7 -1 Z",
    shadow:
      "M-49 -50 C-34 -46 -17 -38 -5 -31 C1 -27 1 -21 2 -14 L3 4 L-7 -1 L-9 -25 C-19 -31 -29 -36 -41 -41 L-48 -44 C-53 -45 -55 -41 -55 -35 L-55 -29 L-60 -29 L-59 -39 C-58 -47 -55 -50 -49 -50 Z",
    outlet: [-59, -29],
  },
  soft: {
    neck: "M-7 0 C-8 -13 -5 -28 -17 -36 C-30 -44 -46 -52 -53 -48 C-59 -44 -54 -35 -56 -29 C-59 -24 -65 -28 -65 -32 C-68 -47 -62 -62 -50 -63 C-37 -64 -15 -51 -3 -43 C13 -32 8 -12 10 3 C4 6 -1 4 -7 0 Z",
    shadow:
      "M-51 -56 C-38 -57 -18 -44 -7 -36 C3 -28 0 -14 3 5 L-7 0 C-8 -13 -5 -28 -17 -36 C-30 -44 -46 -52 -53 -48 C-59 -44 -54 -35 -56 -29 L-61 -29 C-64 -40 -63 -52 -51 -56 Z",
    outlet: [-60, -29],
  },
  tall: {
    neck: "M-7 0 L-10 -40 C-16 -48 -30 -55 -43 -60 C-51 -62 -54 -58 -54 -51 L-55 -41 C-58 -37 -64 -41 -64 -45 L-63 -63 C-62 -71 -55 -75 -47 -72 C-30 -67 -13 -58 -2 -51 C5 -46 7 -42 8 -34 L10 3 C5 7 -1 3 -7 0 Z",
    shadow:
      "M-49 -66 C-31 -62 -18 -54 -6 -46 C0 -42 0 -34 1 -22 L3 5 L-7 0 L-10 -40 C-16 -48 -30 -55 -43 -60 C-51 -62 -54 -58 -54 -51 L-55 -41 L-60 -42 L-59 -55 C-58 -63 -55 -67 -49 -66 Z",
    outlet: [-59, -41],
  },
  low: {
    neck: "M-7 0 L-9 -19 C-22 -27 -38 -35 -48 -37 C-53 -38 -55 -35 -55 -29 C-58 -26 -64 -28 -64 -33 C-65 -45 -58 -51 -49 -50 C-33 -47 -13 -38 1 -29 C8 -24 8 -13 10 3 C5 6 -1 4 -7 0 Z",
    shadow:
      "M-49 -44 C-33 -40 -17 -33 -6 -26 C0 -22 0 -12 3 5 L-7 0 L-9 -19 C-22 -27 -38 -35 -48 -37 C-53 -38 -55 -35 -55 -29 L-61 -30 C-61 -38 -57 -46 -49 -44 Z",
    outlet: [-59, -29],
  },
  squared: {
    neck: "M-7 0 L-10 -31 L-45 -49 C-51 -52 -54 -48 -54 -42 L-54 -32 C-59 -28 -65 -31 -65 -36 L-64 -54 C-64 -60 -59 -65 -52 -64 C-40 -63 -14 -50 -2 -43 C4 -39 7 -34 7 -27 L10 3 C4 6 -1 4 -7 0 Z",
    shadow:
      "M-51 -57 L-5 -34 L3 5 L-7 0 L-10 -31 L-45 -49 C-51 -52 -54 -48 -54 -42 L-54 -32 L-61 -33 L-60 -46 C-60 -54 -57 -59 -51 -57 Z",
    outlet: [-59.5, -32],
  },
};

function addPath(d, id, path, map, kind = "stroke", color = "#000000") {
  pathContours(path, 0.24).forEach((contour, i) => {
    d.add(`${id}/${i}`, contour.points.map(map), kind, color, contour.closed);
  });
}

function addShape(d, id, path, map) {
  addPath(d, `${id}/paper`, path, map, "fill", "paper");
  addPath(d, `${id}/edge`, path, map);
}

function copyMarks(d, scene, select, map, namespace) {
  for (const mark of scene.marks.filter(select)) {
    const id = `${namespace}/${mark.id.split("/").slice(1).join("/")}`;
    d.add(
      id,
      mark.points.map(([x, y]) => map([x / 3, y / 3])),
      mark.kind,
      mark.color,
      mark.closed,
    );
  }
}

function apronPoint([x, y], depth) {
  const top =
    x <= 173 ? 157 + ((x - 32) * 82) / 141 : 239 - ((x - 173) * 78) / 103;

  return [x, top + (y - top) * depth];
}

function handles(d, config) {
  for (const [side, sign] of [
    ["left", -1],
    ["right", 1],
  ]) {
    const x = MOUNT[0] + config.spacing * sign;

    const y =
      MOUNT[1] + config.spacing * 0.45 * sign + (config.handleForward ?? 2);

    const map = ([px, py]) => [
      x + (px - 218) * config.handleSize,
      y - 9 + (py - 64) * config.handleSize,
    ];

    addShape(
      d,
      `handle-${side}/foot`,
      "M-6 -2 C-3 -4 4 -2 7 1 C9 5 1 6 -5 2 Z",
      ([px, py]) => [x + px, y + py],
    );
    addShape(
      d,
      `handle-${side}/stem`,
      "M-2 -8 L2 -7 L3 1 C1 3 -1 1 -3 0 Z",
      ([px, py]) => [x + px, y + py],
    );
    copyMarks(
      d,
      D,
      (mark) => mark.id.startsWith("sink-d/handle/cross/"),
      map,
      `handle-${side}`,
    );
  }
}

function faucet(d, config) {
  const profile = PROFILES[config.profile];
  const place = ([x, y]) => [MOUNT[0] + x, MOUNT[1] + y];
  addShape(
    d,
    "tap/base",
    "M-10 -4 C-4 -6 7 -2 11 3 C11 9 0 9 -9 4 C-12 2 -13 -1 -10 -4 Z",
    place,
  );
  addShape(d, "tap/neck", profile.neck, place);
  addPath(d, "tap/under", profile.shadow, place, "fill");
  const [outletX, outletY] = place(profile.outlet);
  const collar = ([x, y]) => [outletX + x, outletY + y];
  addShape(
    d,
    "tap/collar",
    "M-8 -4 C-3 -5 5 -3 9 0 L9 5 C5 8 -4 6 -8 3 Z",
    collar,
  );
  addPath(
    d,
    "tap/mouth",
    "M-8 2 C-2 6 5 7 9 3 L9 5 C5 8 -4 6 -8 3 Z",
    collar,
    "fill",
  );

  return [outletX, outletY + 6];
}

function angularWater(d, [outletX, outletY], config) {
  const bottom = 169;

  const place = ([x, y]) => [
    outletX + (x - 133) * config.waterWidth,
    outletY + ((y - 82.5) * (bottom - outletY)) / 84.5,
  ];

  copyMarks(
    d,
    B,
    (mark) => mark.id.startsWith("sink-b/water/"),
    place,
    "stream",
  );
  copyMarks(
    d,
    B,
    (mark) => mark.id.startsWith("sink-b/splash/"),
    place,
    "stream",
  );
}

function continuousUnderside(d, depth) {
  const outline = D.marks
    .find((mark) => mark.id === "sink-d/body/edge/0")
    .points.map(([x, y]) => [x / 3, y / 3]);

  const right = outline.findIndex(([x, y]) => x > 274 && y >= 194);

  const left = outline.findIndex(
    ([x, y], index) => index > right && x < 38 && y <= 206,
  );

  const [rx, ry] = outline[right];
  const [lx, ly] = outline[left];

  const inner = pathContours(
    `M${lx} ${ly} C43 216 46 220 57 227 L170 288 C177 291 181 291 187 287 C212 270 240 238 263 216 C270 208 272 200 ${rx} ${ry}`,
    0.24,
  )[0].points;

  d.add(
    "body/continuous-under",
    [...inner, ...outline.slice(right + 1, left + 1)].map((point) =>
      apronPoint(point, depth),
    ),
    "fill",
    "#000000",
    true,
  );
}

function refinement(config) {
  const d = new SinkDrawing(config.id, WIDTH);

  const baseMarks = D.marks.filter(
    (mark) => !/\/tap\/|\/handle\/|\/water\/|\/splash\//.test(mark.id),
  );

  for (const mark of baseMarks.filter(
    (mark) => !mark.id.includes("/letters/"),
  )) {
    if (config.cleanBasin && /\/bowl\/(back|near)\//.test(mark.id)) {continue;}

    if (config.fullUnderside && mark.id === "sink-d/body/under/0") {
      continuousUnderside(d, config.depth);
      continue;
    }

    const transformPoint = ([x, y]) =>
      mark.id.startsWith("sink-d/body/")
        ? apronPoint([x, y], config.depth)
        : [x, y];

    copyMarks(d, { marks: [mark] }, () => true, transformPoint, "base");
  }

  if (config.shadow === "soft") {
    d.ink(
      "bowl/extra-shadow",
      "M143 104 C169 111 212 132 239 146 C249 151 250 155 247 161 C222 144 181 124 153 117 C147 114 144 109 143 104 Z",
    );
  }

  if (config.shadow === "deep") {
    d.ink(
      "bowl/extra-shadow",
      "M139 103 C153 103 198 126 239 146 C251 152 252 157 243 166 L230 177 C234 162 224 157 210 151 L151 124 C142 120 139 112 139 103 Z",
    );
  }

  handles(d, config);
  const outlet = faucet(d, config);
  angularWater(d, outlet, config);
  copyMarks(
    d,
    D,
    (mark) => mark.id.includes("/letters/"),
    (point) => apronPoint(point, config.depth),
    "base",
  );
  const scene = d.finish();

  if (config.width !== 1) {
    scene.marks = scene.marks.map((mark) => ({
      ...mark,
      points: mark.points.map(([x, y]) => [450 + (x - 450) * config.width, y]),
    }));
  }

  return scene;
}

export const SINK_REFINEMENTS = [
  {
    id: "sink-d1",
    letter: "1",
    label: "Direct blend",
    note: "D’s original proportions, centered tap, B’s angular stream.",
    profile: "straight",
    spacing: 33,
    handleSize: 0.6,
    depth: 1,
    width: 1,
    waterWidth: 1,
    shadow: "original",
  },
  {
    id: "sink-d2",
    letter: "2",
    label: "Softer elbows",
    note: "Rounder pipe bends, a slightly deeper sink, softer bowl shadow.",
    profile: "soft",
    spacing: 34,
    handleSize: 0.58,
    depth: 1.08,
    width: 1,
    waterWidth: 0.95,
    shadow: "soft",
    cleanBasin: true,
    fullUnderside: true,
  },
  {
    id: "sink-d3",
    letter: "3",
    label: "Taller tap",
    note: "More height above the bowl, closer handles, a longer falling stream.",
    profile: "tall",
    spacing: 29,
    handleSize: 0.55,
    depth: 1.12,
    width: 0.98,
    waterWidth: 0.9,
    shadow: "original",
  },
  {
    id: "sink-d4",
    letter: "4",
    label: "Low and wide",
    note: "Compact faucet, wider handle spacing, a shallower apron.",
    profile: "low",
    spacing: 35,
    handleForward: 6,
    handleSize: 0.6,
    depth: 0.92,
    width: 1.03,
    waterWidth: 1.1,
    shadow: "original",
  },
  {
    id: "sink-d5",
    letter: "5",
    label: "Deeper shadows",
    note: "Squarer elbows and stronger black shapes, with D’s light lettering.",
    profile: "squared",
    spacing: 33,
    handleSize: 0.6,
    depth: 1.04,
    width: 1,
    waterWidth: 1.05,
    shadow: "deep",
  },
].map((config) => ({
  ...config,
  build: () => refinement(config),
  settings: { ...BASE.settings, seed: "SINK-REFINED-028" },
}));
