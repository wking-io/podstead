import { SinkDrawing, sinkBasin, sinkWater } from "./sink-base.js";
import { pathContours } from "../engine/svg-path.js";

const basin = sinkBasin();

const water = sinkWater();

const WIDTH = 1.55;

const MOUNT = [207, 117];

const faucetProfile = {
  neck: "M-7 0 C-8 -13 -5 -28 -17 -36 C-30 -44 -46 -52 -53 -48 C-59 -44 -54 -35 -56 -29 C-59 -24 -65 -28 -65 -32 C-68 -47 -62 -62 -50 -63 C-37 -64 -15 -51 -3 -43 C13 -32 8 -12 10 3 C4 6 -1 4 -7 0 Z",
  shadow:
    "M-51 -56 C-38 -57 -18 -44 -7 -36 C3 -28 0 -14 3 5 L-7 0 C-8 -13 -5 -28 -17 -36 C-30 -44 -46 -52 -53 -48 C-59 -44 -54 -35 -56 -29 L-61 -29 C-64 -40 -63 -52 -51 -56 Z",
  outlet: [-60, -29],
};

function addPath(d, id, path, map, kind = "stroke", color = "#000000") {
  pathContours(path, 0.24).forEach((contour, i) => {
    d.add(`${id}/${i}`, contour.points.map(map), kind, color, contour.closed);
  });
}

function addOutlinedPath(d, id, path, map) {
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

function apronPoint([x, y]) {
  const top = x <= 173 ? 157 + ((x - 32) * 82) / 141 : 239 - ((x - 173) * 78) / 103;

  return [x, top + (y - top) * 1.08];
}

function handles(d) {
  for (const [side, sign] of [
    ["left", -1],
    ["right", 1],
  ]) {
    const x = MOUNT[0] + 34 * sign;
    const y = MOUNT[1] + 34 * 0.45 * sign + 2;

    const map = ([px, py]) => [
      x + (px - 218) * 0.58,
      y - 9 + (py - 64) * 0.58,
    ];

    addOutlinedPath(
      d,
      `handle-${side}/foot`,
      "M-6 -2 C-3 -4 4 -2 7 1 C9 5 1 6 -5 2 Z",
      ([px, py]) => [x + px, y + py],
    );
    addOutlinedPath(d, `handle-${side}/stem`, "M-2 -8 L2 -7 L3 1 C1 3 -1 1 -3 0 Z", ([px, py]) => [
      x + px,
      y + py,
    ]);
    copyMarks(d, basin, (mark) => mark.id.startsWith("sink-d/handle/cross/"), map, `handle-${side}`);
  }
}

const place = ([x, y]) => [MOUNT[0] + x, MOUNT[1] + y];

function faucet(d) {
  addOutlinedPath(
    d,
    "tap/base",
    "M-10 -4 C-4 -6 7 -2 11 3 C11 9 0 9 -9 4 C-12 2 -13 -1 -10 -4 Z",
    place,
  );
  addOutlinedPath(d, "tap/neck", faucetProfile.neck, place);
  addPath(d, "tap/under", faucetProfile.shadow, place, "fill");
  const [outletX, outletY] = place(faucetProfile.outlet);
  const collar = ([x, y]) => [outletX + x, outletY + y];
  addOutlinedPath(d, "tap/collar", "M-8 -4 C-3 -5 5 -3 9 0 L9 5 C5 8 -4 6 -8 3 Z", collar);
  addPath(d, "tap/mouth", "M-8 2 C-2 6 5 7 9 3 L9 5 C5 8 -4 6 -8 3 Z", collar, "fill");

  return [outletX, outletY + 6];
}

function angularWater(d, [outletX, outletY]) {
  const bottom = 169;

  const place = ([x, y]) => [
    outletX + (x - 133) * 0.95,
    outletY + ((y - 82.5) * (bottom - outletY)) / 84.5,
  ];

  copyMarks(d, water, (mark) => mark.id.startsWith("sink-b/water/"), place, "stream");
  copyMarks(d, water, (mark) => mark.id.startsWith("sink-b/splash/"), place, "stream");
}

function continuousUnderside(d) {
  const outline = basin.marks
    .find((mark) => mark.id === "sink-d/body/edge/0")
    .points.map(([x, y]) => [x / 3, y / 3]);

  const right = outline.findIndex(([x, y]) => x > 274 && y >= 194);
  const left = outline.findIndex(([x, y], index) => index > right && x < 38 && y <= 206);
  const [rx, ry] = outline[right];
  const [lx, ly] = outline[left];

  const inner = pathContours(
    `M${lx} ${ly} C43 216 46 220 57 227 L170 288 C177 291 181 291 187 287 C212 270 240 238 263 216 C270 208 272 200 ${rx} ${ry}`,
    0.24,
  )[0].points;

  d.add(
    "body/continuous-under",
    [...inner, ...outline.slice(right + 1, left + 1)].map(apronPoint),
    "fill",
    "#000000",
    true,
  );
}

export function buildSink() {
  const d = new SinkDrawing("sink-d2", WIDTH);

  for (const mark of basin.marks.filter((mark) => !/\/handle\/|\/letters\//.test(mark.id))) {
    if (mark.id === "sink-d/body/under/0") {
      continuousUnderside(d);
      continue;
    }

    const transformPoint = ([x, y]) =>
      mark.id.startsWith("sink-d/body/") ? apronPoint([x, y]) : [x, y];

    copyMarks(d, { marks: [mark] }, () => true, transformPoint, "base");
  }

  d.ink(
    "bowl/extra-shadow",
    "M143 104 C169 111 212 132 239 146 C249 151 250 155 247 161 C222 144 181 124 153 117 C147 114 144 109 143 104 Z",
  );

  handles(d);
  const outlet = faucet(d);
  angularWater(d, outlet);
  copyMarks(
    d,
    basin,
    (mark) => mark.id.includes("/letters/"),
    apronPoint,
    "base",
  );

  return d.finish();
}
