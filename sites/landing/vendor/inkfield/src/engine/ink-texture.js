import { field, hash, noise2 } from "./random.js";

export function createInkTexture(settings, brush, { solid = false, angle = brush.angle } = {}) {
  const paperSeed = hash(`${settings.seed}/paper`);
  const tooth = (brush.tooth * settings.grain) / (0.55 + settings.pressure * 0.45);
  const dragCos = Math.cos(angle);
  const dragSin = Math.sin(angle);

  return (x, y, inside = 1) => {
    const fine = field(
      Math.floor((x * 2.15) / settings.textureScale),
      Math.floor((y * 2.15) / settings.textureScale),
      paperSeed,
    );

    const fiber = noise2(
      (x * 0.72) / settings.textureScale,
      (y * 1.8) / settings.textureScale,
      paperSeed + 1,
    );

    const ridge = fine * 0.73 + fiber * 0.27;
    const contact = 0.55 + noise2(x * 0.055, y * 0.075, paperSeed + 3) * 0.9;
    const dry = (tooth * contact + (1 - inside) * 0.12 * settings.grain) * (solid ? 0.65 : 1);
    const coverage = ridge < dry ? 0.04 + (ridge / dry) * 0.18 : 1;

    const drag =
      1 -
      brush.drag *
        settings.grain *
        noise2(
          (x * dragCos + y * dragSin) * 0.08,
          (-x * dragSin + y * dragCos) * 1.1,
          paperSeed + 2,
        );

    return coverage * drag * (solid ? 1 : brush.opacity);
  };
}
