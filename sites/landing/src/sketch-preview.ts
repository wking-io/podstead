import type { renderReaper, Settings } from "@podstead/inkfield";
import { defaultBoil } from "./sketch-settings";
import type { SketchRecipe } from "./sketch-settings";

type FrameCache =
  | { status: "empty" }
  | {
      status: "building" | "ready";
      key: string;
      settings: Settings;
      amount: number;
      masks: Array<string>;
      prepared?: ReadonlyArray<string>;
    };

export function createSketchPreview(
  previews: NodeListOf<HTMLElement>,
  artwork: HTMLElement,
  onRender: (seed: string) => void,
  renderDrawing: typeof renderReaper,
  playback: { frames: number; rate: number } = { frames: 3, rate: 1 },
) {
  const canvas = document.createElement("canvas");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const motionNote = document.querySelector<HTMLElement>("#sketch-boil-note");
  let cache: FrameCache = { status: "empty" };
  let boil = defaultBoil();
  let pendingFrame = 0;
  let renderCount = 0;
  let animations: Array<Animation> = [];
  let lifecycle: "visible" | "hidden" = "visible";

  function stopPlayback() {
    for (const animation of animations) {
      animation.cancel();
    }

    animations = [];
  }

  function pauseReason() {
    if (document.hidden || lifecycle === "hidden") {
      return "hidden";
    }

    if (!boil.enabled || boil.amount === 0) {
      return "off";
    }

    if (reducedMotion.matches) {
      return "reduced-motion";
    }

    return null;
  }

  function startPlayback(masks: Array<string>) {
    const duration = (masks.length * 1000) / (boil.fps * playback.rate);

    if (animations.length > 0) {
      for (const animation of animations) {
        animation.effect?.updateTiming({ duration });
      }

      return;
    }

    const keyframes = [...masks, masks[0]].map((maskImage, index) => ({
      maskImage,
      offset: index / masks.length,
      easing: "steps(1, end)",
    }));

    animations = [...previews].map((preview) =>
      preview.animate(keyframes, { duration, iterations: Infinity }),
    );

    const start = document.timeline.currentTime;

    for (const animation of animations) {
      animation.startTime = start;
    }
  }

  function refresh() {
    cancelAnimationFrame(pendingFrame);
    pendingFrame = 0;

    if (motionNote) {
      motionNote.hidden = !reducedMotion.matches;
    }

    if (cache.status === "empty") {
      return;
    }

    const reason = pauseReason();

    if (reason) {
      stopPlayback();
      artwork.dataset.boilState = reason;
    }

    if (reason === "hidden") {
      return;
    }

    if (cache.masks.length === 0 || (!reason && cache.status === "building")) {
      artwork.dataset.boilState = "building";
      pendingFrame = requestAnimationFrame(renderNext);

      return;
    }

    if (!reason) {
      startPlayback(cache.masks);
      artwork.dataset.boilState = "playing";
    }
  }

  function renderNext() {
    pendingFrame = 0;

    if (cache.status !== "building") {
      return;
    }

    const start = performance.now();
    const frame = cache.masks.length;

    let src = cache.prepared?.[frame];

    if (!src) {
      renderDrawing(canvas, cache.settings, {
        paper: "transparent",
        scale: 1,
        boilFrame: Math.floor(frame / playback.rate) % 3,
        motionFrame: frame,
        boilAmount: cache.amount,
      });
      src = canvas.toDataURL("image/png");
      renderCount++;
    }

    const mask = `url("${src}")`;

    cache.masks.push(mask);
    artwork.dataset.renderedFrames = String(renderCount);
    artwork.dataset.boilFrames = String(cache.masks.length);
    artwork.dataset.lastFrameMs = String(performance.now() - start);

    if (frame === 0) {
      for (const preview of previews) {
        preview.style.maskImage = mask;
      }

      onRender(cache.settings.seed);
    }

    if (cache.masks.length === playback.frames) {
      cache = { ...cache, status: "ready" };
    }

    refresh();
  }

  function update(
    settings: Settings,
    nextBoil: SketchRecipe["boil"],
    prepared?: ReadonlyArray<string>,
  ) {
    const monochrome: Settings = {
      ...settings,
      ink: "#000000",
      paper: "transparent",
    };

    const key = JSON.stringify([monochrome, nextBoil.amount]);

    boil = nextBoil;

    if (cache.status === "empty" || cache.key !== key) {
      stopPlayback();
      cache = {
        status: "building",
        key,
        settings: monochrome,
        amount: boil.amount,
        masks: [],
        prepared,
      };
      artwork.dataset.boilFrames = "0";
    }

    refresh();
  }

  function suspend() {
    lifecycle = "hidden";
    cancelAnimationFrame(pendingFrame);
    pendingFrame = 0;
    stopPlayback();
    artwork.dataset.boilState = "hidden";
  }

  reducedMotion.addEventListener("change", refresh);
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("pagehide", suspend);
  window.addEventListener("pageshow", () => {
    lifecycle = "visible";
    refresh();
  });

  return { update };
}
