import test from "node:test";
import assert from "node:assert/strict";
import { createEyeMotion } from "../src/engine/eye-motion.js";
import { eyeMarks } from "../src/art/agent-eyes.js";
import { headScene } from "../src/art/agent-head.js";

test("idle eyes blink and glance at varied intervals, returning to rest with quiet gaps", () => {
  const motion = createEyeMotion();
  const repeat = createEyeMotion();
  const blinks = [];

  let wasClosed = false,
    glanced = false,
    restedAfterGlance = false,
    quiet = 0;

  for (let time = 0; time < 90_000; time += 10) {
    const sample = motion.sample(time);
    assert.deepEqual(sample, repeat.sample(time));
    const { blink, gazeX, gazeY } = sample.pose;
    assert.ok(blink >= 0 && blink <= 1);
    assert.ok(Math.abs(gazeX) <= 6 && Math.abs(gazeY) <= 3);

    if (blink === 1 && !wasClosed) {blinks.push(time);}

    wasClosed = blink === 1;

    if (Math.abs(gazeX) + Math.abs(gazeY) > 1) {glanced = true;}

    if (glanced && !gazeX && !gazeY) {restedAfterGlance = true;}

    if (!sample.active) {
      quiet++;
      assert.ok(sample.nextAt > time);
    }
  }

  assert.ok(blinks.length > 12);
  const gaps = blinks.slice(1).map((t, i) => t - blinks[i]);
  assert.ok(
    gaps.some((gap) => gap < 500),
    "occasional double blink",
  );
  assert.ok(
    gaps.some((gap) => gap > 3000),
    "unhurried blink spacing",
  );
  assert.ok(new Set(gaps.filter((gap) => gap > 500)).size > 4);
  assert.ok(glanced && restedAfterGlance);
  assert.ok(quiet > 7500, "the scheduler sleeps for most of the performance");
});

test("resuming eye motion starts with an open, centered gaze rather than replaying hidden time", () => {
  const motion = createEyeMotion();
  motion.sample(5000);
  motion.reset(3_600_000);
  const sample = motion.sample(3_600_000);
  assert.equal(sample.pose.blink, 0);
  assert.ok(!sample.pose.gazeX && !sample.pose.gazeY);
  assert.equal(sample.active, false);
  assert.ok(sample.nextAt > 3_602_000);
  assert.throws(() => motion.sample(Number.NaN));
  assert.throws(() => motion.sample(0));
});

test("eye poses move pupils and close lids without changing the casing or stored drawing", () => {
  const neutral = structuredClone(eyeMarks("joined"));
  const shifted = eyeMarks("joined", { gazeX: 5, gazeY: -2 });
  assert.deepEqual(shifted[0], neutral[0]);
  assert.ok(shifted[1].points[0][0] > neutral[1].points[0][0]);
  const closed = headScene(30, -15, "joined", { blink: 1 });
  const open = headScene(30, -15, "joined");

  const body = (scene) =>
    scene.marks.filter((m) => !m.id.startsWith("front/eyes/"));

  assert.deepEqual(body(closed), body(open));
  const lids = closed.marks.filter((m) => m.role === "lid");
  assert.equal(lids.length, 2);
  assert.ok(
    lids.every((m) => m.kind === "stroke" && m.width === 4.7 && m.uniform),
  );
  assert.ok(!closed.marks.some((m) => m.role === "pupil"));

  for (const blink of [0, 0.5, 0.94, 1]) {
    for (const yaw of [-62, 0, 62]) {
      const scene = headScene(yaw, 42, "joined", {
        blink,
        gazeX: 6,
        gazeY: -3,
      });

      assert.ok(
        scene.marks.every((m) =>
          m.points.every((p) => p.every(Number.isFinite)),
        ),
      );
    }
  }

  assert.deepEqual(eyeMarks("joined"), neutral);
  assert.deepEqual(
    eyeMarks("focused", { blink: 1, gazeX: 6 }),
    eyeMarks("focused"),
  );
  assert.throws(() => eyeMarks("joined", { blink: Infinity }));
});
