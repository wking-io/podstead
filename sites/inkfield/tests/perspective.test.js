import test from "node:test";
import assert from "node:assert/strict";
import { projectFace } from "../src/engine/perspective.js";

const near = (a, b) =>
  assert.ok(Math.abs(a - b) < 1e-8, `${a} should equal ${b}`);

test("face projection fixes all corners and keeps painted baselines straight", () => {
  const face = [
    [133, 482],
    [523, 722],
    [534, 842],
    [145, 596],
  ];

  const project = projectFace(face);

  for (const [i, corner] of [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].entries()) {
    project(corner).forEach((coordinate, axis) =>
      near(coordinate, face[i][axis]),
    );
  }

  for (const v of [0, 0.3, 0.8, 1]) {
    const a = project([0, v]),
      b = project([1, v]);

    for (const u of [0.1, 0.5, 0.9]) {
      const p = project([u, v]);
      near((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0]), 0);
    }
  }
});

test("face projection also handles parallel edges and rejects collapsed faces", () => {
  const project = projectFace([
    [10, 20],
    [110, 40],
    [120, 90],
    [20, 70],
  ]);

  const middle = project([0.5, 0.5]);
  near(middle[0], 65);
  near(middle[1], 55);
  assert.throws(
    () =>
      projectFace([
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
      ]),
    /area/,
  );
});
