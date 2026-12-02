import { createHeadRenderer } from "./head-renderer.js";
import { boilScene } from "./boil.js";
import { paintDryTexture, paintDryMarks, dryFillPoints } from "./dry-ink.js";
import { displayLayoutMarks } from "../art/agent-display-lettering.js";

const canvas = () => document.createElement("canvas");

export function createAgentComposition(
  target,
  layout,
  { scale = 1.5, ink = "#161616", grain = 1.15, settings = {}, boilAmount = 0 } = {},
) {
  const head = canvas(),
    silhouette = canvas(),
    foreground = canvas();

  const marks = displayLayoutMarks(layout);

  const width = Math.round(layout.width * scale),
    height = Math.round(layout.height * scale);

  const drawingSettings = {
    seed: "AGENT-HEAD-041",
    tool: "carbon",
    width: 1,
    pressure: 1,
    wobble: 0.7,
    ...settings,
    grain,
  };

  const tooth = canvas();
  tooth.width = width;
  tooth.height = height;
  paintDryTexture(tooth, {
    ...drawingSettings,
    scale: (scale * layout.width) / 900,
  });
  const lettering = new Map();

  function textFrame(frame) {
    if (lettering.has(frame)) {
      return lettering.get(frame);
    }

    const text = canvas();
    text.width = width;
    text.height = height;
    const context = text.getContext("2d");
    const scene = boilScene({ marks }, { seed: drawingSettings.seed, frame, amount: boilAmount });
    context.setTransform(scale, 0, 0, scale, 0, 0);
    paintDryMarks(context, scene.marks, drawingSettings);
    context.resetTransform();
    lettering.set(frame, text);

    return text;
  }

  target.width = silhouette.width = foreground.width = width;
  target.height = silhouette.height = foreground.height = height;

  const headRenderer = createHeadRenderer(head, {
    resolution: Math.min(1920, Math.ceil(((640 * layout.head.width) / 540) * scale)),
    eyes: "joined",
    ink,
    grain,
    settings: drawingSettings,
    boilAmount,
    textured: false,
  });

  let color = ink;

  function draw(yaw = 24, pitch = -12, eyePose = {}, boilFrame = 0) {
    const start = performance.now();
    const text = textFrame(boilFrame);
    const afterText = performance.now();
    const scene = headRenderer.render(yaw, pitch, eyePose, boilFrame);
    const afterHead = performance.now();

    const h = layout.head,
      factor = h.width / 540;

    const tx = h.x - (40 / 3) * factor,
      ty = h.y - (410 / 3) * factor;

    const mask = silhouette.getContext("2d");
    mask.resetTransform();
    mask.clearRect(0, 0, silhouette.width, silhouette.height);
    mask.setTransform(factor * scale, 0, 0, factor * scale, tx * scale, ty * scale);
    mask.fillStyle = mask.strokeStyle = "#000";
    mask.lineWidth = 7.2 * drawingSettings.width * (0.36 + 0.64 * drawingSettings.pressure);
    mask.lineJoin = "round";
    mask.lineCap = "round";

    for (const mark of scene.marks) {
      if (
        mark.kind !== "fill" ||
        !/^(cable\/\d+\/fill|shell-\d\/fill|front\/body\/fill|front\/hood\/\d+)$/.test(mark.id)
      ) {
        continue;
      }

      mask.beginPath();
      dryFillPoints(mark, drawingSettings).forEach(([x, y], i) =>
        i ? mask.lineTo(x, y) : mask.moveTo(x, y),
      );
      mask.closePath();
      mask.fill();
      mask.stroke();
    }

    mask.resetTransform();
    const front = foreground.getContext("2d");
    front.clearRect(0, 0, foreground.width, foreground.height);
    front.drawImage(head, tx * scale, ty * scale, 640 * factor * scale, 640 * factor * scale);
    const ctx = target.getContext("2d");
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.drawImage(text, 0, 0);
    ctx.globalCompositeOperation = "destination-out";
    ctx.drawImage(silhouette, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(foreground, 0, 0);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(tooth, 0, 0);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, target.width, target.height);
    ctx.globalCompositeOperation = "source-over";

    target.dataset.debugTextMs = String(afterText - start);
    target.dataset.debugHeadMs = String(afterHead - afterText);
    target.dataset.debugCompositionMs = String(performance.now() - afterHead);
    return { silhouette, foreground, text };
  }

  return {
    render: draw,
    get cachedTextFrames() {
      return lettering.size;
    },
    setInk(value) {
      color = value;
      headRenderer.setInk(value);
    },
  };
}
