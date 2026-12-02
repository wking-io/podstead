import test from "node:test";
import assert from "node:assert/strict";
import { reaper } from "../src/art/reaper.js";
import { SINK_REFINEMENTS } from "../src/art/sink-refinements.js";
import { runningWater, slashingReaper } from "../src/art/landing-motion.js";

void test("running water loops without shifting the faucet, sink, or lettering", () => {
  const source = SINK_REFINEMENTS.find((s) => s.id === "sink-d2").build();
  const before = JSON.stringify(source);
  const fixed = source.marks.filter((m) => !m.id.includes("/stream/"));
  const phases = Array.from({ length: 12 }, (_, i) => runningWater(source, i / 12));
  assert.equal(
    new Set(phases.map((s) => JSON.stringify(s.marks.filter((m) => m.id.startsWith("water/")))))
      .size,
    12,
  );

  for (const scene of phases) {
    for (const mark of fixed) {
      assert.equal(
        scene.marks.find((m) => m.id === mark.id),
        mark,
      );
    }

    assert.equal(new Set(scene.marks.map((m) => m.id)).size, scene.marks.length);
  }

  assert.deepEqual(runningWater(source, 0), runningWater(source, 1));
  assert.equal(JSON.stringify(source), before);
});

void test("scythe action moves the weapon and grip, keeps lettering fixed, and returns exactly to rest", () => {
  const source = reaper();
  const before = JSON.stringify(source);
  assert.equal(slashingReaper(source, 0), source);
  assert.equal(slashingReaper(source, 1), source);
  const letters = source.marks.filter((m) => m.id.includes("/lettering/"));

  for (let i = 1; i < 60; i++) {
    const scene = slashingReaper(source, i / 60);

    for (const letter of letters) {
      assert.equal(
        scene.marks.find((m) => m.id === letter.id),
        letter,
      );
    }

    assert.equal(new Set(scene.marks.map((m) => m.id)).size, scene.marks.length);

    for (const m of scene.marks.filter((m) => !m.id.includes("/lettering/"))) {
      for (const [x, y] of m.points) {
        assert.ok(Number.isFinite(x) && Number.isFinite(y));
        assert.ok(
          x > 4 && x < scene.width - 4 && y > 4 && y < scene.height - 4,
          `${m.id}: clipped`,
        );
      }
    }
  }

  const impact = slashingReaper(source, 0.35);
  assert.ok(impact.marks.some((m) => m.id.includes("/slash/smear")));
  const weapon = source.marks.find((m) => m.id === "reaper/scythe/outer-edge");
  assert.notDeepEqual(impact.marks.find((m) => m.id === weapon.id).points, weapon.points);
  assert.equal(JSON.stringify(source), before);
});

void test("the scythe leaves one outlined sweep with a clear background interior", () => {
  const scene = slashingReaper(reaper(), 0.35);
  const trail = scene.marks.filter((mark) => mark.id.includes("/slash/"));
  assert.equal(trail.length, 2);
  assert.equal(trail[0].kind, "fill");
  assert.equal(trail[0].closed, true);
  assert.equal(trail[0].color, "paper");
  assert.equal(trail[1].kind, "stroke");
  assert.equal(trail[1].closed, true);
  assert.deepEqual(trail[1].points, trail[0].points);
});

void test("the swinging scythe and grip stay in front of the hat and body cutouts", () => {
  for (const progress of [0.1, 0.25, 0.35, 0.6, 0.9]) {
    const { marks } = slashingReaper(reaper(), progress);
    const firstWeapon = marks.findIndex((mark) => mark.id.includes("/scythe/"));
    const lastBody = marks.findLastIndex((mark) => /\/(robe|hood|cap|face)\//.test(mark.id));
    assert.ok(firstWeapon > lastBody, `Body ink covers the weapon at ${progress}`);
    assert.ok(marks.findIndex((mark) => mark.id === "reaper/hand/grip/edge") > firstWeapon);
  }
});

void test("the slash follows the blade tip and its leading point sweeps right", () => {
  const source = reaper();
  const bladeId = "reaper/scythe/blade/edge";
  const blade = source.marks.find((mark) => mark.id === bladeId);

  const tipIndex = blade.points.reduce(
    (lowest, point, index, points) => (point[1] > points[lowest][1] ? index : lowest),
    0,
  );

  for (const progress of [4 / 15, 5 / 15, 6 / 15, 7 / 15]) {
    const scene = slashingReaper(source, progress);
    const trail = scene.marks.find((mark) => mark.id === "reaper/slash/smear-outline");
    const tip = scene.marks.find((mark) => mark.id === bladeId).points[tipIndex];
    const headIndex = trail.points.length / 2 - 1;
    assert.ok(
      Math.hypot(trail.points[headIndex][0] - tip[0], trail.points[headIndex][1] - tip[1]) < 1e-9,
      "The trail must meet the moving blade tip",
    );
    assert.ok(tip[0] > trail.points[headIndex - 1][0], "The leading point must face right");
    assert.ok(tip[1] < trail.points[headIndex - 1][1], "The slash must follow the upward swing");
  }

  for (const progress of [0.1, 0.2, 0.5, 0.6, 0.9]) {
    assert.equal(
      slashingReaper(source, progress).marks.some((mark) => mark.id.includes("/slash/")),
      false,
    );
  }
});
