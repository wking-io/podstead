import { boilScene } from "../engine/boil.js";
import { dryFillPoints } from "../engine/dry-ink.js";

export { paintDryTexture } from "../engine/dry-ink.js";

export function retracePencilOutline(points, id, settings, frame, amount) {
  const mark = { kind: "fill", id, closed: true, points };
  const scene = boilScene({ marks: [mark] }, { seed: settings.seed, frame, amount });

  return dryFillPoints(scene.marks[0], settings);
}
