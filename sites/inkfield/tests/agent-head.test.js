import test from "node:test";
import assert from "node:assert/strict";
import {
  headScene,
  headTransform,
  HEAD_SIZE,
  HEAD_LIMITS,
} from "../src/art/agent-head.js";

test("head turns its front toward the target, exposing the correct casing planes", () => {
  assert.ok(headTransform(40, 0)([0, 0, 60])[0] > 0);
  assert.ok(headTransform(-40, 0)([0, 0, 60])[0] < 0);
  assert.ok(headTransform(0, 30)([0, 0, 60])[1] < 0);
  assert.deepEqual(headScene(0, 0).surfaces, ["front"]);
  assert.ok(headScene(40, 0).surfaces.includes("shell-3"));
  assert.ok(headScene(-40, 0).surfaces.includes("shell-1"));
  assert.ok(headScene(0, 30).surfaces.includes("shell-2"));
  assert.ok(headScene(0, -30).surfaces.includes("shell-0"));
});

test("all supported head angles retain clear margins, unique strokes, and a single pen weight", () => {
  for (const yaw of [-HEAD_LIMITS.yaw, -48, 0, 48, HEAD_LIMITS.yaw]) {
    for (const pitch of [-HEAD_LIMITS.pitch, -34, 0, 34, HEAD_LIMITS.pitch]) {
      const scene = headScene(yaw, pitch);
      assert.equal(
        new Set(scene.marks.map((mark) => mark.id)).size,
        scene.marks.length,
      );

      for (const mark of scene.marks) {
        assert.ok(["ink", "paper"].includes(mark.color));

        if (mark.kind === "stroke") {
          assert.equal(mark.width, 4.7);
          assert.equal(mark.uniform, true);
        }

        for (const point of mark.points)
          {for (const value of point) {
            assert.ok(Number.isFinite(value));
            assert.ok(
              value > 8 && value < HEAD_SIZE - 8,
              `Clipped ${mark.id} at ${yaw}, ${pitch}: ${value}`,
            );
          }}
      }
    }
  }
});

test("returning to a head pose reproduces its original contours", () => {
  const first = headScene(26, -14);
  headScene(-50, 40);
  assert.deepEqual(headScene(26, -14), first);
  assert.throws(() => headScene(Number.NaN, 0));
  assert.throws(() => headScene(0, Infinity));
});
