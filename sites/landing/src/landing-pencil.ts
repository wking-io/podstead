import { getStroke, getStrokePoints } from "perfect-freehand";
import {
  paintDryTexture,
  renderPencilToggleFill,
  retracePencilLine,
  REAPER_CANVAS_WIDTH,
  REAPER_LINE_WIDTH,
} from "@podstead/inkfield";
import { createPencilGuide } from "./pencil-guide";
import type { PencilSample } from "./pencil-guide";
import { defaultRecipe } from "./sketch-settings";
import { createSketchPreview } from "./sketch-preview";

const svg = "http://www.w3.org/2000/svg";

const controls =
  "a,button,input,select,textarea,label,summary,[role=button],[role=link],[contenteditable]:not([contenteditable=false]),[onclick]";

function pathData(points: Array<[number, number]>) {
  return points.length
    ? "M" + points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L") + "Z"
    : "";
}

function pencilOptions(pen: boolean, scale: number) {
  const widthPx = Math.min(2, REAPER_LINE_WIDTH * scale + 0.5);

  return {
    size: widthPx / scale,
    thinning: pen ? 0.2 : 0,
    smoothing: 0.58,
    streamline: 0.32,
    simulatePressure: false,
    last: true,
  };
}

export function initializeLandingPencil(paper: HTMLElement) {
  const recipe = defaultRecipe();
  const stage = paper.querySelector<HTMLElement>(".landing-stage");
  const reference = paper.querySelector<HTMLElement>(".reaper-trigger");
  const toggle = paper.querySelector<HTMLButtonElement>(".pencil-toggle");
  const fills = paper.querySelectorAll<HTMLElement>(".pencil-toggle-fill");
  const fill = fills.item(0);

  if (!stage || !reference || !toggle || !fill) {
    return;
  }

  const layer = document.createElementNS(svg, "svg");
  layer.classList.add("pencil-ink");
  layer.setAttribute("aria-hidden", "true");
  layer.setAttribute("focusable", "false");
  layer.style.setProperty("--pencil-cycle", `${3 / recipe.boil.fps}s`);

  const frames = Array.from({ length: 3 }, () => document.createElementNS(svg, "g"));
  const live = document.createElementNS(svg, "path");
  layer.append(...frames, live);
  paper.append(layer);
  paper.classList.add("pencil-paper");
  let nextId = 0;
  let redraw = 0;

  let active: {
    pointer: number;
    pen: boolean;
    scale: number;
    guide: ReturnType<typeof createPencilGuide>;
  } | null = null;

  function applyGrain() {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 128;
    paintDryTexture(tile, { ...recipe.settings, scale: 1 });
    layer.style.maskImage = `url("${tile.toDataURL()}")`;
  }

  function collect(event: PointerEvent) {
    if (!active) {
      return;
    }

    const bounds = paper.getBoundingClientRect();
    const coalesced = event.getCoalescedEvents?.() ?? [];

    for (const sample of [...coalesced, event]) {
      const x = (sample.clientX - bounds.left) / active.scale;
      const y = (sample.clientY - bounds.top) / active.scale;
      const previous = active.guide.points.at(-1);

      active.guide.append([x, y, sample.pressure || previous?.[2] || 0.5]);
    }
  }

  function paintLive() {
    redraw = 0;

    if (active) {
      live.setAttribute(
        "d",
        pathData(getStroke(active.guide.points, pencilOptions(active.pen, active.scale))),
      );
    }
  }

  function cancelStroke() {
    cancelAnimationFrame(redraw);
    redraw = 0;
    live.removeAttribute("d");
    const pointer = active?.pointer;
    active = null;

    if (pointer !== undefined && paper.hasPointerCapture(pointer)) {
      paper.releasePointerCapture(pointer);
    }
  }

  const mobile = matchMedia("(pointer: coarse) and (hover: none)");
  let fillPreview: ReturnType<typeof createSketchPreview> | undefined;

  const setDrawing = (enabled: boolean) => {
    cancelStroke();
    paper.classList.toggle("pencil-enabled", enabled);
    toggle.setAttribute("aria-pressed", String(enabled));
    const showFill = enabled && !toggle.hidden;

    if (showFill && !fillPreview) {
      fillPreview = createSketchPreview(
        fills,
        fill,
        (seed) => { fill.dataset.seed = seed; },
        renderPencilToggleFill,
      );
    }

    fillPreview?.update(recipe.settings, { ...recipe.boil, enabled: showFill && recipe.boil.enabled });
  };

  const setDefaultMode = () => {
    toggle.hidden = !mobile.matches;
    setDrawing(!mobile.matches);
  };

  setDefaultMode();
  mobile.addEventListener("change", setDefaultMode);
  toggle.addEventListener("click", () => setDrawing(!paper.classList.contains("pencil-enabled")));

  paper.addEventListener("pointerdown", (event) => {
    if (
      !paper.classList.contains("pencil-enabled") ||
      !event.isPrimary ||
      event.button !== 0 ||
      active
    ) {
      return;
    }

    const route = event.composedPath();

    if (Array.from(paper.querySelectorAll(controls)).some((control) => route.includes(control))) {
      return;
    }

    event.preventDefault();

    if (!layer.style.maskImage) {
      applyGrain();
    }

    const widthPercent = Number.parseFloat(
      getComputedStyle(reference).getPropertyValue("--art-width"),
    );

    const scale =
      (stage.getBoundingClientRect().width * widthPercent) / (100 * REAPER_CANVAS_WIDTH);

    layer.style.maskSize = `${128 * scale}px`;
    live.setAttribute("transform", `scale(${scale})`);
    paper.setPointerCapture(event.pointerId);
    active = { pointer: event.pointerId, pen: event.pointerType === "pen", scale, guide: createPencilGuide(scale) };
    collect(event);
    paintLive();
  });

  paper.addEventListener("pointermove", (event) => {
    if (active?.pointer !== event.pointerId) {
      return;
    }

    collect(event);

    if (!redraw) {
      redraw = requestAnimationFrame(paintLive);
    }
  });

  paper.addEventListener("pointerup", (event) => {
    if (!active || active.pointer !== event.pointerId) {
      return;
    }

    collect(event);
    const { scale, guide, pen } = active;
    const options = pencilOptions(pen, scale);

    const centerline = getStrokePoints(guide.points, options).map(({ point, pressure }): PencilSample => [
      point[0],
      point[1],
      pressure,
    ]);

    const id = `pencil-${nextId++}`;
    frames.forEach((frame, index) => {
      const path = document.createElementNS(svg, "path");
      const trace = retracePencilLine(centerline, id, recipe.settings, index, recipe.boil.amount);
      path.setAttribute("transform", `scale(${scale})`);
      path.setAttribute("d", pathData(getStroke(trace, { ...options, streamline: 0 })));
      frame.append(path);
    });
    cancelStroke();
  });

  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    paper.addEventListener(type, (event) => {
      if (active?.pointer === event.pointerId) {
        cancelStroke();
      }
    });
  }

  window.addEventListener("pagehide", cancelStroke);
}
