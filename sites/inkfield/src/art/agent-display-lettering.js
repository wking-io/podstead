import { pathContours } from "../engine/svg-path.js";
import { resample } from "../engine/geometry.js";

import { REFERENCE_WORDS } from "./agent-reference-words.js";

// Preserve the individual faces, counters, spacing, and two T shapes from the supplied lettering.
export function displayWord(
  text,
  { x, y, width, height, rise = -0.06, pen = 5.8, id = text },
) {
  const reference = REFERENCE_WORDS[text];

  if (!reference)
    {throw new Error("Reference lettering supports AGENT and FIRST");}

  // Remove the source's rising baseline before applying the layout's own rise.
  const flatten = ([px, py]) => [px, py + px * reference.slope];

  const letters = reference.letters.map((letter) => ({
    letter: letter.letter,
    body: letter.body.map(flatten),
    counter: letter.counters[0]?.map(flatten),
  }));

  const points = letters.flatMap((letter) => letter.body);

  const minX = Math.min(...points.map((p) => p[0])),
    maxX = Math.max(...points.map((p) => p[0]));

  const minY = Math.min(...points.map((p) => p[1])),
    maxY = Math.max(...points.map((p) => p[1]));

  const place = ([px, py]) => {
    const u = (px - minX) / (maxX - minX),
      v = (py - minY) / (maxY - minY);

    return [x + u * width, y + v * height + (u - 0.5) * width * rise];
  };

  const shadows = [],
    faces = [],
    outlines = [],
    counters = [];

  const mark = (key, pts, kind, color) => ({
    id: `${id}/${key}`,
    points: pts,
    kind,
    color,
    width: pen,
    closed: true,
    uniform: true,
    tool: kind === "fill" ? "wax" : "carbon",
  });

  // The reference has one shared ink mass behind each word, including its open counters.
  // Its outer envelope follows the drawn letters rather than enclosing them in a rectangle.
  const bodies = letters.map((letter) => letter.body.map(place));

  const top = [],
    bottom = [];

  for (let px = x + 0.01; px < x + width; px += 1.5) {
    const intersections = [];

    for (const body of bodies)
      {for (let i = 0; i < body.length; i++) {
        const a = body[i],
          b = body[(i + 1) % body.length];

        if ((a[0] <= px && b[0] > px) || (b[0] <= px && a[0] > px))
          {intersections.push(
            a[1] + ((b[1] - a[1]) * (px - a[0])) / (b[0] - a[0]),
          );}
      }}

    if (intersections.length) {
      top.push([px, Math.min(...intersections)]);
      bottom.push([px, Math.max(...intersections)]);
    }
  }

  shadows.push(
    mark("shared-backing", [...top, ...bottom.toReversed()], "fill", "#161616"),
  );
  letters.forEach((letter, index) => {
    const body = letter.body.map(place);
    // Filled extrusion keeps a single contour pen weight while giving the type its heavy shadow.
    const layers = Math.ceil(height * 0.1);

    for (let layer = 0; layer <= layers; layer++) {
      const depth = layer / layers;
      shadows.push(
        mark(
          `${index}/shadow-${layer}`,
          body.map(([px, py]) => [
            px + height * 0.075 * depth,
            py + height * 0.105 * depth,
          ]),
          "fill",
          "#161616",
        ),
      );
    }

    // A connected backing mass, with a soft rim rather than isolated skinny outlines.
    for (const depth of [0, 1]) {
      shadows.push({
        ...mark(
          `${index}/backing-${depth}`,
          body.map(([px, py]) => [
            px + height * 0.075 * depth,
            py + height * 0.105 * depth,
          ]),
          "stroke",
          "#161616",
        ),
        width: pen * 2.25,
      });
    }

    faces.push(mark(`${index}/face`, body, "fill", "paper"));
    outlines.push(mark(`${index}/edge`, body, "stroke", "#161616"));

    if (letter.counter)
      {counters.push(
        mark(`${index}/counter`, letter.counter.map(place), "fill", "#161616"),
      );}
  });

  return [...shadows, ...faces, ...outlines, ...counters];
}

function trailingCable(data, pen, id) {
  const center = resample(pathContours(data, 1.2)[0].points, 2);
  const radius = pen * 1.45;

  const edges = center.map((p, i) => {
    const a = center[Math.max(0, i - 1)],
      b = center[Math.min(center.length - 1, i + 1)];

    const angle = Math.atan2(b.y - a.y, b.x - a.x);

    return [
      [p.x - Math.sin(angle) * radius, p.y + Math.cos(angle) * radius],
      [p.x + Math.sin(angle) * radius, p.y - Math.cos(angle) * radius],
    ];
  });

  const body = [
    ...edges.map((edge) => edge[0]),
    ...edges.toReversed().map((edge) => edge[1]),
  ];

  const base = { width: pen, uniform: true, tool: "carbon" };

  const marks = [
    {
      ...base,
      id: `${id}/fill`,
      kind: "fill",
      color: "paper",
      points: body,
      closed: true,
    },
    {
      ...base,
      id: `${id}/edge`,
      kind: "stroke",
      color: "#161616",
      points: body,
      closed: true,
    },
  ];

  for (let i = 12; i < edges.length - 5; i += 19)
    {marks.push({
      ...base,
      id: `${id}/rib-${i}`,
      kind: "stroke",
      color: "#161616",
      points: edges[i],
    });}

  return marks;
}

export const DISPLAY_LAYOUTS = [
  {
    id: "sides",
    number: "01",
    name: "One word on each side",
    width: 1680,
    height: 850,
    head: { x: 505, y: 175, width: 650 },
    words: [
      { text: "AGENT", x: 40, y: 365, width: 635, height: 205, rise: -0.07 },
      { text: "FIRST", x: 1120, y: 365, width: 510, height: 205, rise: -0.07 },
    ],
  },
  {
    id: "stacked",
    number: "02",
    name: "Stacked below",
    width: 1050,
    height: 1120,
    head: { x: 165, y: 60, width: 760 },
    words: [
      { text: "AGENT", x: 95, y: 535, width: 840, height: 214, rise: -0.065 },
      { text: "FIRST", x: 80, y: 735, width: 860, height: 215, rise: -0.065 },
    ],
    cable:
      "M254 438 C113 496 74 706 111 868 C139 987 493 984 687 997 C849 1008 1014 965 939 888 C923 871 899 870 874 885",
  },
  {
    id: "behind",
    number: "03",
    name: "Big type behind",
    width: 1200,
    height: 1200,
    head: { x: 180, y: 355, width: 850 },
    words: [
      { text: "AGENT", x: 42, y: 175, width: 1100, height: 290, rise: -0.055 },
      { text: "FIRST", x: 55, y: 860, width: 1080, height: 268, rise: -0.055 },
    ],
  },
];

export function displayLayoutMarks(layout) {
  const pen = (layout.head.width / 540) * 4.7;

  return [
    ...(layout.cable
      ? trailingCable(layout.cable, pen, `${layout.id}/cable`)
      : []),
    ...layout.words.flatMap((word, index) =>
      displayWord(word.text, {
        ...word,
        pen,
        id: `${layout.id}/word-${index}`,
      }),
    ),
  ];
}

// Review round: retain the approved letter contours while tightening the two rows.
export const POSTER_LAYOUTS = [
  {
    id: "close-set",
    number: "A",
    name: "Close set",
    width: 1200,
    height: 1200,
    head: { x: 175, y: 400, width: 800 },
    words: [
      { text: "AGENT", x: 30, y: 205, width: 1120, height: 335, rise: -0.055 },
      { text: "FIRST", x: 40, y: 790, width: 1110, height: 320, rise: -0.055 },
    ],
  },
  {
    id: "big-block",
    number: "B",
    name: "Big block",
    width: 1200,
    height: 1200,
    head: { x: 200, y: 420, width: 760 },
    words: [
      { text: "AGENT", x: 30, y: 220, width: 1120, height: 380, rise: -0.025 },
      { text: "FIRST", x: 40, y: 730, width: 1110, height: 355, rise: -0.025 },
    ],
  },
  {
    id: "tight-stack",
    number: "C",
    name: "Tight stack",
    width: 1200,
    height: 1200,
    head: { x: 185, y: 383, width: 800 },
    words: [
      { text: "AGENT", x: 30, y: 235, width: 1120, height: 370, rise: -0.065 },
      { text: "FIRST", x: 40, y: 680, width: 1110, height: 365, rise: -0.065 },
    ],
  },
  {
    id: "off-center",
    number: "D",
    name: "Off-center",
    width: 1200,
    height: 1200,
    head: { x: 320, y: 410, width: 730 },
    words: [
      { text: "AGENT", x: 30, y: 205, width: 1120, height: 355, rise: -0.055 },
      { text: "FIRST", x: 40, y: 745, width: 1110, height: 345, rise: -0.055 },
    ],
  },
  {
    id: "rising",
    number: "E",
    name: "Rising rows",
    width: 1200,
    height: 1200,
    head: { x: 165, y: 390, width: 750 },
    words: [
      { text: "AGENT", x: 30, y: 215, width: 1120, height: 345, rise: -0.12 },
      { text: "FIRST", x: 40, y: 760, width: 1110, height: 340, rise: -0.12 },
    ],
  },
];
