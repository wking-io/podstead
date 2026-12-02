import { render } from "../engine/renderer.js";
import { boilScene } from "../engine/boil.js";
import { CLOUD_B_STUDIES } from "../art/cloud-b-studies.js";

const drawing = CLOUD_B_STUDIES.find((study) => study.id === "cloud-b4");

export function renderCloud(canvas, settings, options = {}) {
  const scene = boilScene(drawing.build(settings), {
    seed: settings.seed,
    frame: options.boilFrame ?? 0,
    amount: options.boilAmount ?? 1,
  });

  return render(canvas, scene, {
    ...drawing.settings,
    ...settings,
    ...options,
  });
}
