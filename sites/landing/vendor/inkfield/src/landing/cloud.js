import { render } from "../engine/renderer.js";
import { boilScene } from "../engine/boil.js";
import { buildCloud, CLOUD_B_SETTINGS } from "../art/cloud.js";

export function renderCloud(canvas, settings, options = {}) {
  const scene = boilScene(buildCloud(settings), {
    seed: settings.seed,
    frame: options.boilFrame ?? 0,
    amount: options.boilAmount ?? 1,
  });

  return render(canvas, scene, {
    ...CLOUD_B_SETTINGS,
    ...settings,
    ...options,
  });
}
