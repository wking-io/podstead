import {
  artworks,
  artworkId,
  currentLayoutMode,
  defaultLayout,
  normalizePlacement,
  restoreLayout,
} from "./layout-settings";
import type { ArtworkId, LayoutMode, LayoutProfile, Placement } from "./layout-settings";
import { keyboardPlacement, transformPlacement } from "./layout-geometry";
import type { Operation, Point } from "./layout-geometry";

type Gesture =
  | { status: "idle" }
  | {
      status: "active";
      id: ArtworkId;
      mode: LayoutMode;
      pointer: number;
      operation: Operation;
      start: Placement;
      from: Point;
    };

function required<T extends Element>(selector: string): T {
  const node = document.querySelector<T>(selector);

  if (!node) {
    throw new Error(`Missing artwork layout element: ${selector}`);
  }

  return node;
}

function operationFor(value: string | undefined): Operation {
  switch (value) {
    case "resize-nw":
    case "resize-ne":
    case "resize-sw":
    case "resize-se":
    case "rotate":
      return value;
    default:
      return "move";
  }
}

function targetOperation(
  frame: HTMLElement,
  target: EventTarget | null,
): Operation {
  const button = [...frame.querySelectorAll<HTMLButtonElement>("button")].find(
    (node) => node === target,
  );

  return operationFor(button?.dataset.operation);
}

export function createLayoutStage(onChange: (changed: boolean) => void) {
  const stage = required<HTMLElement>(".landing-design");
  const overlay = document.createElement("div");
  overlay.className = "layout-overlay";
  overlay.hidden = true;
  stage.append(overlay);

  const items = artworks.map((art) => {
    const id = artworkId.parse(art.id);
    const node = required<HTMLElement>(art.selector);
    const frame = document.createElement("div");
    frame.className = "layout-frame";
    frame.dataset.artwork = id;
    frame.tabIndex = 0;
    frame.setAttribute("role", "group");
    frame.setAttribute(
      "aria-label",
      `${art.label} position. Arrow keys move; Shift moves faster.`,
    );
    frame.innerHTML = `<span class="layout-name">${art.label}</span>${["nw", "ne", "sw", "se"].map((corner) => `<button class="layout-handle layout-${corner}" type="button" data-operation="resize-${corner}" aria-label="Resize ${art.label}, ${corner}" tabindex="-1"></button>`).join("")}<button class="layout-handle layout-rotate" type="button" data-operation="rotate" aria-label="Rotate ${art.label}" tabindex="-1">↻</button>`;
    overlay.append(frame);

    return { ...art, id, node, frame, base: { x: 0, y: 0, width: 1 } };
  });

  const layout = restoreLayout();
  let selected: ArtworkId = "cloud";
  let gesture: Gesture = { status: "idle" };
  let pendingFrame = 0;

  function profile() {
    return layout.profiles[currentLayoutMode()];
  }

  function measure() {
    for (const item of items) {
      item.node.classList.remove("artwork-positioned");
    }

    const bounds = stage.getBoundingClientRect();

    for (const item of items) {
      const box = item.node.getBoundingClientRect();
      item.base = {
        x: box.left + box.width / 2 - bounds.left,
        y: box.top + box.height / 2 - bounds.top,
        width: box.width,
      };
    }

    return bounds;
  }

  function capture(): LayoutProfile {
    const bounds = stage.getBoundingClientRect();

    const placementFor = (id: ArtworkId): Placement => {
      const item = items.find((candidate) => candidate.id === id);

      if (!item) {
        throw new Error(`Missing drawing ${id}`);
      }

      return normalizePlacement({
        x: (item.base.x / bounds.width) * 100,
        y: (item.base.y / bounds.height) * 100,
        width: (item.base.width / bounds.width) * 100,
        rotation: 0,
      });
    };

    return {
      viewport: { width: bounds.width, height: bounds.height },
      drawings: {
        agent: placementFor("agent"),
        sink: placementFor("sink"),
        reaper: placementFor("reaper"),
        cloud: placementFor("cloud"),
      },
    };
  }

  function paint() {
    const active = profile();

    if (!active) {
      return;
    }

    const bounds = stage.getBoundingClientRect();

    for (const item of items) {
      const value = active.drawings[item.id];
      const x = (value.x * bounds.width) / 100;
      const y = (value.y * bounds.height) / 100;
      const width = (value.width * bounds.width) / 100;
      item.node.style.setProperty("--art-x", `${x - item.base.x}px`);
      item.node.style.setProperty("--art-y", `${y - item.base.y}px`);
      item.node.style.setProperty(
        "--art-scale",
        String(width / item.base.width),
      );
      item.node.style.setProperty("--art-rotation", `${value.rotation}deg`);
      item.node.classList.add("artwork-positioned");
      Object.assign(item.frame.style, {
        left: `${x}px`,
        top: `${y}px`,
        width: `${width}px`,
        height: `${width / item.ratio}px`,
        transform: `translate(-50%, -50%) rotate(${value.rotation}deg)`,
      });
      item.frame.dataset.selected = String(item.id === selected);

      for (const button of item.frame.querySelectorAll("button")) {
        button.tabIndex = item.id === selected ? 0 : -1;
      }
    }
  }

  function refresh() {
    measure();

    if (!overlay.hidden && !profile()) {
      layout.profiles[currentLayoutMode()] = capture();
    }

    paint();
    onChange(false);
  }

  function setPlacement(id: ArtworkId, next: Placement) {
    const active = profile();

    if (active) {
      active.drawings[id] = normalizePlacement(next);
      paint();
      onChange(true);
    }
  }

  function finish(cancelled: boolean) {
    if (gesture.status === "idle") {
      return;
    }

    const previous = gesture;
    gesture = { status: "idle" };

    if (cancelled) {
      const original = layout.profiles[previous.mode];

      if (original) {
        original.drawings[previous.id] = previous.start;
        paint();
        onChange(true);
      }
    }

    const item = items.find((candidate) => candidate.id === previous.id);

    if (item?.frame.hasPointerCapture(previous.pointer)) {
      item.frame.releasePointerCapture(previous.pointer);
    }
  }

  function finishPointer(event: PointerEvent, cancelled: boolean) {
    if (gesture.status === "active" && gesture.pointer === event.pointerId) {
      finish(cancelled || gesture.mode !== currentLayoutMode());
    }
  }

  function select(id: ArtworkId) {
    selected = id;
    paint();
    onChange(false);
  }

  function keydown(event: KeyboardEvent, id: ArtworkId) {
    if (event.key === "Escape") {
      finish(true);

      return;
    }

    if (
      !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
    ) {
      return;
    }

    const active = profile();

    if (!active) {
      return;
    }

    event.preventDefault();
    const frame = items.find((item) => item.id === id)?.frame;
    const operation = frame ? targetOperation(frame, event.target) : "move";
    setPlacement(id, keyboardPlacement(active.drawings[id], event.key, event.shiftKey, stage.getBoundingClientRect(), operation));
  }

  for (const item of items) {
    item.frame.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || gesture.status !== "idle") {
        return;
      }

      const active = profile();

      if (!active) {
        return;
      }

      event.preventDefault();
      select(item.id);
      const operation = targetOperation(item.frame, event.target);
      gesture = {
        status: "active",
        id: item.id,
        mode: currentLayoutMode(),
        pointer: event.pointerId,
        operation,
        start: { ...active.drawings[item.id] },
        from: { x: event.clientX, y: event.clientY },
      };
      item.frame.focus({ preventScroll: true });
      item.frame.setPointerCapture(event.pointerId);
    });
    item.frame.addEventListener("pointermove", (event) => {
      if (gesture.status !== "active" || gesture.pointer !== event.pointerId) {
        return;
      }

      if (gesture.mode !== currentLayoutMode()) {
        finish(true);

        return;
      }

      setPlacement(
        gesture.id,
        transformPlacement(
          gesture.start,
          gesture.from,
          { x: event.clientX, y: event.clientY },
          stage.getBoundingClientRect(),
          item.ratio,
          gesture.operation,
          event.shiftKey,
        ),
      );
    });
    item.frame.addEventListener("pointerup", (event) => finishPointer(event, false));
    item.frame.addEventListener("pointercancel", (event) => finishPointer(event, true));
    item.frame.addEventListener("lostpointercapture", (event) => finishPointer(event, true));
    item.frame.addEventListener("keydown", (event) => keydown(event, item.id));
    item.frame.addEventListener("focusin", () => select(item.id));
  }

  function scheduleRefresh() {
    finish(true);
    cancelAnimationFrame(pendingFrame);
    pendingFrame = requestAnimationFrame(refresh);
  }

  new ResizeObserver(scheduleRefresh).observe(stage);
  window.addEventListener("resize", scheduleRefresh);
  void document.fonts.ready.then(scheduleRefresh);
  measure();
  paint();

  return {
    snapshot: () => structuredClone(layout),
    selection: () => ({ id: selected, value: profile()?.drawings[selected] }),
    select,
    edit(key: keyof Placement, value: number) {
      finish(true);
      const current = profile()?.drawings[selected];

      if (current && Number.isFinite(value)) {
        setPlacement(selected, { ...current, [key]: value });
      }
    },
    open() {
      overlay.hidden = false;
      stage.dataset.arranging = "true";
      refresh();
    },
    close() {
      finish(true);
      overlay.hidden = true;
      delete stage.dataset.arranging;
    },
    reset() {
      finish(true);
      const mode = currentLayoutMode();
      const permanent = defaultLayout.profiles[mode];

      if (permanent) {
        layout.profiles[mode] = structuredClone(permanent);
      } else {
        delete layout.profiles[mode];
      }

      refresh();
      onChange(true);
    },
  };
}
