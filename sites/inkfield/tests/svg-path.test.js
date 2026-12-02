import test from "node:test";
import assert from "node:assert/strict";
import { pathContours } from "../src/engine/svg-path.js";
import {
  reaper,
  REAPER_SETTINGS,
  REAPER_LINE_WIDTH,
} from "../src/art/reaper.js";
import { prepareStroke } from "../src/engine/renderer.js";

test("SVG geometry keeps compound paths separate and distinguishes open gestures", () => {
  const contours = pathContours("M1 2 L4 2 L4 7 Z M10 11 C10 15 20 15 20 11");
  assert.equal(contours.length, 2);
  assert.equal(contours[0].closed, true);
  assert.equal(contours[1].closed, false);
  assert.deepEqual(contours[0].points[0], [1, 2]);
  assert.deepEqual(contours[1].points[0], [10, 11]);
  assert.deepEqual(contours[1].points.at(-1), [20, 11]);
  assert.ok(contours[1].points.some((p) => p[1] > 11));
});

test("SVG geometry rejects unsupported commands and incomplete control points", () => {
  assert.throws(() => pathContours("M0 0 Q1 2 3 4"), /Unsupported/);
  assert.throws(() => pathContours("M0 0 C1 2 3"), /Incomplete/);
  assert.throws(() => pathContours("L0 0"), /begin with M/);
  assert.throws(() => pathContours("M0 0", 0));
});

test("the reaper is repeatable, one ink, with paper knockouts and no accent marks", () => {
  const a = reaper(REAPER_SETTINGS),
    b = reaper(REAPER_SETTINGS);

  assert.deepEqual(a, b);
  assert.ok(a.marks.length > 40 && a.marks.length < 140);
  assert.ok(a.marks.every((m) => m.color === "#000000" || m.color === "paper"));
  assert.ok(a.marks.some((m) => m.color === "paper"));
  assert.equal(new Set(a.marks.map((m) => m.id)).size, a.marks.length);
  assert.ok(Math.abs(a.width / a.height - 262 / 324) < 0.0002);
});

test("the simplified reaper uses the same pen footprint for all retained strokes", () => {
  const strokes = reaper().marks.filter((m) => m.kind === "stroke");
  assert.ok(strokes.length > 15);

  for (const stroke of strokes) {
    assert.equal(stroke.width, REAPER_LINE_WIDTH);
    assert.equal(stroke.uniform, true);
    assert.equal(stroke.tool, "carbon");
    assert.ok(!/hatch|grain|wear|crack|knuckle|brow/.test(stroke.id));

    for (const seed of ["REAPER-028", "ANOTHER-EDITION"]) {
      const points = prepareStroke(stroke, { ...REAPER_SETTINGS, seed });
      assert.ok(
        points.every((p) => Math.abs(p.r - REAPER_LINE_WIDTH / 2) < 1e-10),
      );
    }
  }
});
