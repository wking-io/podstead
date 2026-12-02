import test from "node:test";
import assert from "node:assert/strict";
import {
  random,
  curve,
  ellipse,
  resample,
  prepareStroke,
  DEFAULTS,
  resolveSettings,
  lettering,
  hatch,
} from "../src/engine/index.js";
import { makeScene, SCENES } from "../src/art/scenes.js";

test("random streams are repeatable and seed-sensitive", () => {
  const stream = (seed) => {
    const r = random(seed);

    return Array.from({ length: 50 }, r);
  };

  assert.deepEqual(stream("edition-A"), stream("edition-A"));
  assert.notDeepEqual(stream("edition-A"), stream("edition-B"));
});

test("arc-distance sampling preserves pressure and endpoints, ignoring repeated points", () => {
  const result = resample(
    [
      [0, 0, 0.2],
      [0, 0, 0.2],
      [10, 0, 1],
    ],
    2,
  );

  assert.deepEqual(
    result.map((p) => p.x),
    [0, 2, 4, 6, 8, 10],
  );
  assert.equal(result[0].p, 0.2);
  assert.equal(result.at(-1).p, 1);
  assert.ok(Math.abs(result[2].p - 0.52) < 1e-8);
  assert.throws(() => resample([[0, 0]], 0));
  assert.throws(() => resample([[Number.NaN, 0]], 1));
});

test("every example has stable unique mark identities and finite gestures, including closed seams", () => {
  for (const scene of Object.keys(SCENES)) {
    const a = makeScene(scene, DEFAULTS),
      b = makeScene(scene, DEFAULTS);

    assert.deepEqual(a, b);
    assert.equal(new Set(a.marks.map((m) => m.id)).size, a.marks.length);

    for (const mark of a.marks) {
      const points = prepareStroke(mark, DEFAULTS);

      for (const p of points)
        {for (const v of Object.values(p))
          {assert.ok(
            Number.isFinite(v),
            `${scene}/${mark.id} contains a non-finite value`,
          );}}
    }
  }
});

test("adding unrelated marks does not perturb an existing stroke", () => {
  const mark = {
    id: "contour",
    points: curve([
      [10, 20],
      [100, 40],
      [200, 20],
    ]),
    width: 4,
  };

  const before = prepareStroke(mark, DEFAULTS);
  prepareStroke(
    { id: "new-detail", points: ellipse(60, 30, 12, 20), closed: true },
    DEFAULTS,
  );
  assert.deepEqual(before, prepareStroke(mark, DEFAULTS));
  assert.notDeepEqual(
    before,
    prepareStroke(mark, { ...DEFAULTS, seed: "another" }),
  );
});

test("pressure increases the deposited footprint", () => {
  const mark = {
    id: "pressure",
    points: [
      [10, 20],
      [100, 20],
    ],
    width: 8,
  };

  const light = prepareStroke(mark, { ...DEFAULTS, pressure: 0.4 });
  const heavy = prepareStroke(mark, { ...DEFAULTS, pressure: 1.5 });
  assert.ok(heavy.every((p, i) => p.r > light[i].r));
});

test("closed curves and single dots remain finite across many sizes and seeds", () => {
  for (let n = 1; n < 80; n++) {
    for (const points of [
      ellipse(20, 20, n / 3, n / 5),
      [[1, 1]],
      [
        [1, 1],
        [1, 1],
      ],
    ]) {
      const prepared = prepareStroke(
        { id: "loop", points, closed: true },
        { ...DEFAULTS, seed: String(n) },
      );

      assert.ok(prepared.every((p) => Object.values(p).every(Number.isFinite)));
    }
  }
});

test("hatching splits a concave polygon into separate interior spans", () => {
  const u = [
    [0, 0],
    [10, 0],
    [10, 10],
    [7, 10],
    [7, 3],
    [3, 3],
    [3, 10],
    [0, 10],
  ];

  const marks = hatch(u, { spacing: 2, angle: 0, width: 0.2, irregularity: 0 });
  const row = marks.filter((m) => m.points[0][1] === 6);
  assert.equal(row.length, 2);
  assert.deepEqual(
    [
      row[0].points[0][0],
      row[0].points.at(-1)[0],
      row[1].points[0][0],
      row[1].points.at(-1)[0],
    ],
    [0, 3, 7, 10],
  );
  assert.throws(() => hatch(u, { spacing: 0 }));
});

test("lettering normalizes case and accents and makes unsupported glyphs explicit", () => {
  assert.deepEqual(lettering("café"), lettering("CAFE"));
  assert.deepEqual(lettering("♥"), lettering("?"));
  const letters = lettering("A\nB", { id: "title" });
  assert.equal(new Set(letters.map((m) => m.id)).size, letters.length);
  assert.ok(letters.some((m) => m.points.some((p) => p[1] > 60)));
});

test("settings reject invalid values and bound supported numeric ranges", () => {
  assert.throws(() => resolveSettings({ tool: "missing" }));
  assert.throws(() => resolveSettings({ pressure: Number.NaN }));
  assert.throws(() => resolveSettings({ paper: "missing" }));
  assert.equal(resolveSettings({ grain: 10 }).grain, 1.5);
});
