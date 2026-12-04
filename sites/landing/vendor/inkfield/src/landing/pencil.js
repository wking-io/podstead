import { boilScene } from "../engine/boil.js";
import { prepareStroke } from "../engine/renderer.js";

export { paintDryTexture } from "../engine/dry-ink.js";

export { REAPER_CANVAS_WIDTH, REAPER_LINE_WIDTH } from "../art/reaper.js";

export function retracePencilLine(points, id, settings, frame, amount) {
  const mark = { kind: "stroke", id, points };
  const scene = boilScene({ marks: [mark] }, { seed: settings.seed, frame, amount });

  return prepareStroke(scene.marks[0], settings).map(({ x, y, pressure }) => [
    x,
    y,
    Math.min(pressure, 1),
  ]);
}
