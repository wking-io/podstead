import test from "node:test";
import assert from "node:assert/strict";
import { render } from "../src/engine/renderer.js";

const stroke = {
  id: "sample",
  kind: "stroke",
  points: [
    [0, 0],
    [10, 10],
  ],
};

const invalidMarks = [
  ["numeric id", { ...stroke, id: 1 }, /unique, non-empty id/],
  ["empty id", { ...stroke, id: "" }, /unique, non-empty id/],
  ["unknown operation", { ...stroke, kind: "erase" }, /Unknown mark kind/],
  ["empty geometry", { ...stroke, points: [] }, /Invalid points/],
  ["non-finite geometry", { ...stroke, points: [[0, Infinity]] }, /Invalid points/],
  ["missing coordinate", { ...stroke, points: [[0]] }, /Invalid points/],
  ["zero width", { ...stroke, width: 0 }, /Invalid width/],
  ["excessive width", { ...stroke, width: 201 }, /Invalid width/],
  ["excessive pressure", { ...stroke, pressure: 4.1 }, /Invalid pressure/],
  ["non-finite pressure", { ...stroke, pressure: Number.NaN }, /Invalid pressure/],
  [
    "negative tracing seed",
    { ...stroke, retrace: { seed: -1, guideSeed: 0, amount: 1 } },
    /Invalid pen tracing/,
  ],
  [
    "oversized guide seed",
    { ...stroke, retrace: { seed: 0, guideSeed: 4_294_967_296, amount: 1 } },
    /Invalid pen tracing/,
  ],
  [
    "excessive tracing",
    { ...stroke, retrace: { seed: 0, guideSeed: 1, amount: 2.6 } },
    /Invalid pen tracing/,
  ],
];

function assertRejected(scene, error, options = {}) {
  const target = { width: 17, height: 23 };
  assert.throws(() => render(target, scene, options), error);
  assert.deepEqual(target, { width: 17, height: 23 });
}

await test("invalid drawing operations are rejected before changing the output canvas", () => {
  for (const [name, mark, error] of invalidMarks) {
    assert.doesNotThrow(
      () => assertRejected({ width: 20, height: 20, marks: [mark] }, error),
      name,
    );
  }

  assertRejected({ width: 20, height: 20, marks: [stroke, stroke] }, /unique, non-empty id/);
});

await test("invalid dimensions and excessive render sizes are rejected before allocation", () => {
  for (const width of [0, -1, Infinity, Number.NaN, 4097]) {
    assertRejected({ width, height: 20, marks: [] }, /Scene dimensions/);
  }

  for (const height of [0, -1, Infinity, Number.NaN, 4097]) {
    assertRejected({ width: 20, height, marks: [] }, /Scene dimensions/);
  }

  assertRejected({ width: 4096, height: 4096, marks: [] }, /20 megapixel/, { scale: 2 });
  assertRejected({ width: 20, height: 20, marks: [] }, /Scale must be finite/, {
    scale: Number.NaN,
  });
});
