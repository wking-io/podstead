import { test, expect } from "@playwright/test";
import { endWeight } from "../src/engine";

test("the end envelope has exact finite support and a smooth join", () => {
  for (const reach of [0.05, 0.22, 0.4]) {
    for (const falloff of [1, 2, 4]) {
      expect(endWeight(-0.2, reach, falloff)).toBe(1);
      expect(endWeight(0, reach, falloff)).toBe(1);
      expect(endWeight(reach, reach, falloff)).toBe(0);
      expect(endWeight(0.5, reach, falloff)).toBe(0);
      // A zero derivative at both joins prevents visible seams.
      const h = reach * 1e-6;
      expect((1 - endWeight(h, reach, falloff)) / h).toBeLessThan(0.001);
      expect(endWeight(reach - h, reach, falloff) / h).toBeLessThan(0.001);
      let previous = 1;

      for (let i = 1; i <= 100; i++) {
        const current = endWeight((reach * i) / 100, reach, falloff);
        expect(current).toBeLessThanOrEqual(previous);
        expect(current).toBeGreaterThanOrEqual(0);
        previous = current;
      }
    }
  }
});
