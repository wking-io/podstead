import test from "node:test";
import assert from "node:assert/strict";
import { boilScene, traceNoise } from "../src/engine/boil.js";
import { prepareStroke, resolveSettings } from "../src/engine/renderer.js";
import { reaper, REAPER_SETTINGS } from "../src/art/reaper.js";

const settings = resolveSettings(REAPER_SETTINGS);

const positions = (mark) => prepareStroke(mark, settings).map(({ x, y }) => [x, y]);

await test("boil retraces fixed guide paths with deterministic pen passes and the same pen weight", () => {
  const scene = reaper();
  const original = structuredClone(scene);
  const options = { seed: "REAPER-028", frame: 1, amount: 1 };
  const first = boilScene(scene, options);
  const second = boilScene(scene, { ...options, frame: 2 });
  assert.deepEqual(scene, original);
  assert.equal(boilScene(scene, { ...options, frame: 0 }), scene);
  assert.equal(boilScene(scene, { ...options, amount: 0 }), scene);
  assert.deepEqual(first, boilScene(scene, options));

  for (const [index, mark] of first.marks.entries()) {
    const source = scene.marks[index];
    assert.equal(mark.points, source.points);
    assert.equal(mark.width, source.width);
    assert.equal(mark.color, source.color);

    if (mark.kind !== "stroke") {
      continue;
    }

    const a = prepareStroke(mark, settings);
    const base = prepareStroke(source, settings);
    assert.notDeepEqual(positions(mark), positions(second.marks[index]));
    assert.equal(a.length, base.length);
    a.forEach((sample, i) => {
      assert.equal(sample.r, base[i].r);
      assert.ok(Math.hypot(sample.x - base[i].x, sample.y - base[i].y) < 6);
    });
  }
});

await test("separate pen strokes retrace independently even at the same paper coordinates", () => {
  const points = [
    [10, 20],
    [80, 40],
    [140, 20],
  ];

  const scene = {
    width: 200,
    height: 200,
    marks: [
      { id: "first-line", kind: "stroke", points, uniform: true, width: 4 },
      { id: "another-line", kind: "stroke", points, uniform: true, width: 4 },
    ],
  };

  const result = boilScene(scene, { seed: "test", frame: 1 });
  assert.notDeepEqual(positions(result.marks[0]), positions(result.marks[1]));

  const shifted = boilScene(
    {
      ...scene,
      marks: scene.marks.map((mark) => ({
        ...mark,
        points: mark.points.map(([x, y]) => [x + 100, y + 100]),
      })),
    },
    { seed: "test", frame: 1 },
  );

  positions(shifted.marks[0]).forEach(([x, y], i) => {
    const base = positions(result.marks[0])[i];
    assert.ok(Math.abs(x - base[0] - 100) < 1e-8);
    assert.ok(Math.abs(y - base[1] - 100) < 1e-8);
  });
});

await test("fill and cutout contours follow their own outline tracing, and closed traces stay periodic", () => {
  const points = [
    [10, 20],
    [30, 40],
    [50, 20],
    [10, 20],
  ];

  const scene = {
    width: 100,
    height: 100,
    marks: [
      { id: "ink", kind: "fill", closed: true, points },
      { id: "paper", kind: "fill", closed: true, color: "paper", points },
      {
        id: "edge",
        kind: "stroke",
        closed: true,
        width: 4,
        uniform: true,
        points,
      },
    ],
  };

  for (const frame of [1, 2]) {
    const result = boilScene(scene, { seed: "test", frame });
    assert.deepEqual(positions(result.marks[0]), positions(result.marks[2]));
    assert.deepEqual(positions(result.marks[1]), positions(result.marks[2]));
  }

  assert.equal(traceNoise(0, 100, 37, 123, true), traceNoise(100, 100, 37, 123, true));
  assert.throws(() => boilScene(scene, { frame: 3 }));
  assert.throws(() => boilScene(scene, { amount: Number.NaN }));
});
