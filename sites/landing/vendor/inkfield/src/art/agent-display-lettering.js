import { REFERENCE_WORDS } from "./agent-reference-words.js";

function backingContour(bodies, x, width) {
  const top = [],
    bottom = [];

  for (let px = x + 0.01; px < x + width; px += 1.5) {
    const intersections = [];

    for (const body of bodies) {
      for (let i = 0; i < body.length; i++) {
        const a = body[i],
          b = body[(i + 1) % body.length];

        if ((a[0] <= px && b[0] > px) || (b[0] <= px && a[0] > px)) {
          intersections.push(a[1] + ((b[1] - a[1]) * (px - a[0])) / (b[0] - a[0]));
        }
      }
    }

    if (intersections.length) {
      top.push([px, Math.min(...intersections)]);
      bottom.push([px, Math.max(...intersections)]);
    }
  }

  return [...top, ...bottom.toReversed()];
}

export function displayWord(text, { x, y, width, height, rise = -0.06, pen = 5.8, id = text }) {
  const reference = REFERENCE_WORDS[text];

  if (!reference) {
    throw new Error("Reference lettering supports AGENT and FIRST");
  }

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

  const bodies = letters.map((letter) => letter.body.map(place));

  shadows.push(mark("shared-backing", backingContour(bodies, x, width), "fill", "#161616"));
  letters.forEach((letter, index) => {
    const body = letter.body.map(place);
    const layers = Math.ceil(height * 0.1);

    for (let layer = 0; layer <= layers; layer++) {
      const depth = layer / layers;
      shadows.push(
        mark(
          `${index}/shadow-${layer}`,
          body.map(([px, py]) => [px + height * 0.075 * depth, py + height * 0.105 * depth]),
          "fill",
          "#161616",
        ),
      );
    }

    for (const depth of [0, 1]) {
      shadows.push({
        ...mark(
          `${index}/backing-${depth}`,
          body.map(([px, py]) => [px + height * 0.075 * depth, py + height * 0.105 * depth]),
          "stroke",
          "#161616",
        ),
        width: pen * 2.25,
      });
    }

    faces.push(mark(`${index}/face`, body, "fill", "paper"));
    outlines.push(mark(`${index}/edge`, body, "stroke", "#161616"));

    if (letter.counter) {
      counters.push(mark(`${index}/counter`, letter.counter.map(place), "fill", "#161616"));
    }
  });

  return [...shadows, ...faces, ...outlines, ...counters];
}

export function displayLayoutMarks(layout) {
  const pen = (layout.head.width / 540) * 4.7;

  return layout.words.flatMap((word, index) =>
    displayWord(word.text, { ...word, pen, id: `${layout.id}/word-${index}` }),
  );
}

export const agentLayout = {
  id: "tight-stack",
  width: 1200,
  height: 1200,
  head: { x: 185, y: 383, width: 800 },
  words: [
    { text: "AGENT", x: 30, y: 235, width: 1120, height: 370, rise: -0.065 },
    { text: "FIRST", x: 40, y: 680, width: 1110, height: 365, rise: -0.065 },
  ],
};
