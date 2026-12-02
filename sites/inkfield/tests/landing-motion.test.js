import test from "node:test";
import assert from "node:assert/strict";
import { reaper } from "../src/art/reaper.js";
import { SINK_REFINEMENTS } from "../src/art/sink-refinements.js";
import { runningWater, slashingReaper } from "../src/art/landing-motion.js";

test("running water loops without shifting the faucet, sink, or lettering", () => {
  const source = SINK_REFINEMENTS.find(s => s.id === "sink-d2").build();
  const before = JSON.stringify(source);
  const fixed = source.marks.filter(m => !m.id.includes("/stream/"));
  const phases = Array.from({ length: 12 }, (_, i) => runningWater(source, i / 12));
  assert.equal(new Set(phases.map(s => JSON.stringify(s.marks.filter(m => m.id.startsWith("water/"))))).size, 12);

  for (const scene of phases) {
    for (const mark of fixed) {assert.equal(scene.marks.find(m => m.id === mark.id), mark);}

    assert.equal(new Set(scene.marks.map(m => m.id)).size, scene.marks.length);
  }

  assert.deepEqual(runningWater(source, 0), runningWater(source, 1));
  assert.equal(JSON.stringify(source), before);
});

test("scythe action moves the weapon and grip, keeps lettering fixed, and returns exactly to rest", () => {
  const source = reaper();
  const before = JSON.stringify(source);
  assert.equal(slashingReaper(source, 0), source);
  assert.equal(slashingReaper(source, 1), source);
  const letters = source.marks.filter(m => m.id.includes("/lettering/"));

  for (let i = 1; i < 60; i++) {
    const scene = slashingReaper(source, i / 60);

    for (const letter of letters) {assert.equal(scene.marks.find(m => m.id === letter.id), letter);}

    assert.equal(new Set(scene.marks.map(m => m.id)).size, scene.marks.length);

    for (const m of scene.marks.filter(m => !m.id.includes("/lettering/"))) {for (const [x, y] of m.points) {
      assert.ok(Number.isFinite(x) && Number.isFinite(y));
      assert.ok(x > 4 && x < scene.width - 4 && y > 4 && y < scene.height - 4, `${m.id}: clipped`);
    }}
  }

  const impact = slashingReaper(source, 0.35);
  assert.ok(impact.marks.some(m => m.id.includes("/slash/smear")));
  const weapon = source.marks.find(m => m.id === "reaper/scythe/outer-edge");
  assert.notDeepEqual(impact.marks.find(m => m.id === weapon.id).points, weapon.points);
  assert.equal(JSON.stringify(source), before);
});
