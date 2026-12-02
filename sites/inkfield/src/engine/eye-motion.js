import { random } from "./random.js";

export const RESTING_EYES = Object.freeze({ blink: 0, gazeX: 0, gazeY: 0 });

const ease = (t) => t * t * (3 - 2 * t);

const BLINK_DURATION = 260;

const DOUBLE_GAP = 130;

function blinkAt(time) {
  if (time < 0 || time >= BLINK_DURATION) {return 0;}

  if (time < 80) {return ease(time / 80);}

  if (time < 115) {return 1;}

  return 1 - ease((time - 115) / 145);
}

/** A repeatable performance with quiet gaps; nextAt lets the UI sleep between gestures. */
export function createEyeMotion({ seed = "AGENT-EYES-09", start = 0 } = {}) {
  const blinkRandom = random(`${seed}/blinks`);
  const glanceRandom = random(`${seed}/glances`);

  let blink,
    glance,
    lastTime = start;

  function planBlink(after, first = false) {
    const at =
      after + (first ? 2200 : 2600) + blinkRandom() * (first ? 1400 : 3200);

    const double = blinkRandom() < 0.22;

    return {
      at,
      double,
      end: at + BLINK_DURATION + (double ? BLINK_DURATION + DOUBLE_GAP : 0),
    };
  }

  function planGlance(after, first = false) {
    const at =
      after + (first ? 4200 : 6500) + glanceRandom() * (first ? 1600 : 4800);

    const directions = [
      [-5, -0.8],
      [5, 0.8],
      [-3, -2.5],
      [3, -2.5],
      [0, -2.7],
    ];

    const [x, y] = directions[Math.floor(glanceRandom() * directions.length)];
    const hold = 550 + glanceRandom() * 500;

    return { at, x, y, hold, end: at + 150 + hold + 260 };
  }

  function reset(time) {
    if (!Number.isFinite(time))
      {throw new Error("Eye motion time must be finite");}

    lastTime = time;
    blink = planBlink(time, true);
    glance = planGlance(time, true);
  }

  reset(start);

  return {
    reset,
    sample(time) {
      if (!Number.isFinite(time))
        {throw new Error("Eye motion time must be finite");}

      if (time < lastTime)
        {throw new Error("Eye motion time must not go backwards; reset first");}

      lastTime = time;

      while (time >= blink.end) {blink = planBlink(blink.end);}

      while (time >= glance.end) {glance = planGlance(glance.end);}

      let active = false;
      let nextAt = Infinity;
      let closure = 0;

      if (time < blink.at) {nextAt = blink.at;}
      else {
        const elapsed = time - blink.at;

        if (elapsed < BLINK_DURATION) {
          closure = blinkAt(elapsed);
          active = true;
        } else if (elapsed < BLINK_DURATION + DOUBLE_GAP) {
          nextAt = blink.at + BLINK_DURATION + DOUBLE_GAP;
        } else {
          closure = blinkAt(elapsed - BLINK_DURATION - DOUBLE_GAP);
          active = true;
        }
      }

      let gaze = 0;

      if (time < glance.at) {nextAt = Math.min(nextAt, glance.at);}
      else {
        const elapsed = time - glance.at;

        if (elapsed < 150) {
          gaze = ease(elapsed / 150);
          active = true;
        } else if (elapsed < 150 + glance.hold) {
          gaze = 1;
          nextAt = Math.min(nextAt, glance.at + 150 + glance.hold);
        } else {
          gaze = 1 - ease((elapsed - 150 - glance.hold) / 260);
          active = true;
        }
      }

      return {
        pose: {
          blink: closure,
          gazeX: glance.x * gaze,
          gazeY: glance.y * gaze,
        },
        active,
        nextAt,
      };
    },
  };
}
