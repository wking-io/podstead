import { curve, ellipse } from "../engine/geometry.js";

const TAU = Math.PI * 2;

const clamp = (x, low = 0, high = 1) => Math.max(low, Math.min(high, x));

const ease = (t) => t * t * (3 - 2 * t);

function mark(id, points, width, kind = "stroke", closed = false) {
  return {
    id,
    points,
    width,
    kind,
    closed,
    color: "#000000",
    tool: kind === "fill" ? "wax" : "carbon",
    uniform: true,
  };
}

export function runningWater(scene, phase) {
  if (!Number.isFinite(phase)) {throw new Error("Water phase must be finite");}

  phase = ((phase % 1) + 1) % 1;

  const width = scene.marks.find((m) =>
    m.id.includes("/stream/water/edge"),
  ).width;

  const flow = (x, y) => {
    const t = clamp((y - 282) / 225);

    return [
      x + Math.sin(t * TAU * 1.4 - phase * TAU) * 9 * Math.sin(t * Math.PI),
      y,
    ];
  };

  const pulse = 0.5 + Math.sin(phase * TAU * 2) * 0.5;
  const source = scene.marks.find((m) => m.id.includes("/stream/water/edge"));
  const guide = source.points;
  const lip = 23 + pulse * 5;

  const left = [
    guide[0],
    guide[14],
    guide[13],
    guide[12],
    ...curve([guide[12], [421, 462], [425, 489], [441 - lip, 502]]).slice(1),
  ].map(([x, y]) => flow(x, y));

  const right = [
    guide[1],
    guide[2],
    guide[3],
    guide[4],
    ...curve([guide[4], [450, 463], [452, 489], [441 + lip, 502]]).slice(1),
  ].map(([x, y]) => flow(x, y));

  const stream = [];

  for (let i = 0; i < 2; i++) {
    const t = (phase + i * 0.5) % 1;
    const rx = 27 + t * 55;
    const ry = 7 + t * 12;
    const gap = 0.08 + ease(clamp((t - 0.55) / 0.45)) * 0.3;

    for (const [side, offset] of [
      ["front", 0],
      ["back", Math.PI],
    ]) {
      const points = Array.from({ length: 32 }, (_, k) => {
        const a = offset + (gap + (k / 31) * (0.86 - gap * 2)) * Math.PI;

        return [441 + Math.cos(a) * rx, 503 + Math.sin(a) * ry];
      });

      stream.push(mark(`water/ripple-${i}-${side}`, points, width));
    }
  }

  const paper = scene.marks.find((m) => m.id.includes("/stream/water/paper"));
  stream.push(
    { ...paper, points: [...left, ...right.toReversed()] },
    { ...source, points: left, closed: false },
    { ...source, id: `${source.id}/right`, points: right, closed: false },
  );

  for (let i = 0; i < 3; i++) {
    const t = (phase + i / 3) % 1;
    const y = 294 + t * 178;
    stream.push(
      mark(
        `water/current-${i}`,
        curve([flow(440, y), flow(442, y + 10), flow(440, y + 20)]),
        width,
      ),
    );
  }

  stream.push(
    mark(
      "water/impact",
      curve([
        [411 - pulse * 5, 496],
        [418 - pulse * 4, 503],
        [438, 507 + pulse * 2],
        [460 + pulse * 4, 503],
        [470 + pulse * 4, 496],
      ]),
      width,
    ),
  );

  for (let i = 0; i < 3; i++) {
    const t = (phase + i / 3) % 1;
    const flight = Math.sin(t * Math.PI);

    if (flight < 0.12) {continue;}

    const side = i % 2 ? 1 : -1;
    const x = 441 + side * (22 + t * (38 + i * 5));
    const y = 501 - flight * (23 + i * 5);
    stream.push(
      mark(
        `water/drop-${i}`,
        ellipse(
          x,
          y,
          3.5 * Math.sqrt(flight),
          5.5 * Math.sqrt(flight),
          side * t * 0.7,
        ),
        width,
        "fill",
        true,
      ),
    );
  }

  const first = scene.marks.findIndex((m) => m.id.includes("/stream/"));

  return {
    ...scene,
    marks: [
      ...scene.marks.slice(0, first),
      ...stream,
      ...scene.marks.slice(first).filter((m) => !m.id.includes("/stream/")),
    ],
  };
}

export function slashAngle(progress) {
  if (progress <= 0.2) {return -14 * ease(progress / 0.2);}

  if (progress <= 0.36)
    {return -14 + 79 * (1 - (1 - (progress - 0.2) / 0.16) ** 3);}

  if (progress <= 0.5) {return 65 + 7 * ease((progress - 0.36) / 0.14);}

  return 72 * (1 - ease((progress - 0.5) / 0.5));
}

function rotate([x, y], angle) {
  const c = Math.cos(angle),
    s = Math.sin(angle);

  const depth = 1 - 0.1 * s * s;

  return [
    475 + ((x - 475) * c - (y - 529) * s) * depth,
    529 + ((x - 475) * s + (y - 529) * c) * depth,
  ];
}

function slashTrail(progress, angle, width) {
  if (progress <= 0.2 || progress >= 0.58) {return [];}

  const strength = Math.sin(((progress - 0.2) / 0.38) * Math.PI);
  const head = -2.33 + angle;
  const tail = head - (0.25 + strength * 1.55);

  const outer = [],
    inner = [];

  for (let i = 0; i <= 48; i++) {
    const t = i / 48,
      a = tail + (head - tail) * t;

    const r = 410,
      thickness = Math.sin(t * Math.PI) * 37 * strength;

    outer.push([
      475 + Math.cos(a) * (r + thickness),
      529 + Math.sin(a) * (r + thickness),
    ]);
    inner.push([
      475 + Math.cos(a) * (r - thickness * 0.22),
      529 + Math.sin(a) * (r - thickness * 0.22),
    ]);
  }

  const marks = [
    mark(
      "reaper/slash/smear",
      [...outer, ...inner.reverse()],
      width,
      "fill",
      true,
    ),
  ];

  for (let line = 0; line < 2; line++) {
    const r = 452 + line * 13;

    const points = Array.from({ length: 35 }, (_, i) => {
      const a = tail + 0.08 + ((head - tail - 0.15) * i) / 34;

      return [475 + Math.cos(a) * r, 529 + Math.sin(a) * r];
    });

    marks.push(mark(`reaper/slash/speed-${line}`, points, width));
  }

  return marks;
}

export function slashingReaper(scene, progress) {
  if (!Number.isFinite(progress) || progress < 0 || progress > 1)
    {throw new Error("Slash progress must be between zero and one");}

  if (progress === 0 || progress === 1) {return scene;}

  const angle = (slashAngle(progress) * Math.PI) / 180;
  const moving = /\/scythe\/|\/hand\/(grip|gap-a|gap-b)/;

  const marks = scene.marks.map((m) => {
    if (moving.test(m.id))
      {return { ...m, points: m.points.map((p) => rotate(p, angle)) };}

    if (m.id.includes("/hand/wrist-left/"))
      {return {
        ...m,
        points: m.points.map(([x, y]) => {
          const amount = ease(clamp((613 - y) / 65));
          const turned = rotate([x, y], angle);

          return [x + (turned[0] - x) * amount, y + (turned[1] - y) * amount];
        }),
      };}

    return m;
  });

  const index = marks.findIndex((m) => m.id.includes("/scythe/"));

  return {
    ...scene,
    marks: [
      ...marks.slice(0, index),
      ...slashTrail(progress, angle, marks[0].width),
      ...marks.slice(index),
    ],
  };
}
