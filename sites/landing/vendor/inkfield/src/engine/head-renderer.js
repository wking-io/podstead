import { HEAD_SIZE, headScene } from "../art/agent-head.js";
import { paintDryTexture, paintDryMarks } from "./dry-ink.js";
import { DEFAULT_EYES, eyeMarks } from "../art/agent-eyes.js";
import { boilScene } from "./boil.js";

const canvas = (size) =>
  Object.assign(document.createElement("canvas"), {
    width: size,
    height: size,
  });

export function createHeadRenderer(
  target,
  {
    resolution = 960,
    grain = 1.15,
    ink = "#000000",
    eyes = DEFAULT_EYES,
    settings = {},
    boilAmount = 0,
    textured = true,
  } = {},
) {
  const artwork = canvas(resolution);
  const tooth = canvas(resolution);
  const ctx = artwork.getContext("2d", { willReadFrequently: true });
  const out = target.getContext("2d", { willReadFrequently: true });
  const scale = resolution / HEAD_SIZE;
  target.width = resolution;
  target.height = resolution;
  let color = ink;
  let toothAmount = grain;
  let eyeStyle = eyes;
  eyeMarks(eyeStyle);

  function makeTooth() {
    if (textured) {
      paintDryTexture(tooth, { ...settings, scale, grain: toothAmount });
    }
  }

  function render(yaw, pitch, eyePose = {}, boilFrame = 0) {
    const scene = boilScene(headScene(yaw, pitch, eyeStyle, eyePose), {
      seed: settings.seed ?? "AGENT-HEAD-041",
      frame: boilFrame,
      amount: boilAmount,
    });

    ctx.resetTransform();
    ctx.clearRect(0, 0, resolution, resolution);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    paintDryMarks(ctx, scene.marks, { ...settings, grain: toothAmount });
    ctx.resetTransform();

    if (textured) {
      ctx.globalCompositeOperation = "destination-in";
      ctx.drawImage(tooth, 0, 0);
    }

    out.globalCompositeOperation = "source-over";
    out.clearRect(0, 0, resolution, resolution);
    out.drawImage(artwork, 0, 0);
    out.globalCompositeOperation = "source-in";
    out.fillStyle = color;
    out.fillRect(0, 0, resolution, resolution);
    out.globalCompositeOperation = "source-over";

    return scene;
  }

  makeTooth();

  return {
    render,
    setInk(value) {
      color = value;
    },
    setEyes(value) {
      eyeMarks(value);
      eyeStyle = value;
    },
    setGrain(value) {
      if (!Number.isFinite(value)) {
        throw new Error("Grain must be finite");
      }

      toothAmount = Math.max(0, Math.min(1.5, value));
      makeTooth();
    },
  };
}
