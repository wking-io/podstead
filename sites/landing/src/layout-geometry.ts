import { normalizePlacement } from "./layout-settings";
import type { Placement } from "./layout-settings";

export type Point = { x: number; y: number };

export type Frame = {
  width: number;
  height: number;
  left: number;
  top: number;
};

export type Operation =
  "move" | "resize-nw" | "resize-ne" | "resize-sw" | "resize-se" | "rotate";

export function keyboardPlacement(current: Placement, key: string, fast: boolean, frame: Frame, operation: Operation): Placement {
  const direction = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  const step = fast ? 10 : 1;

  if (operation !== "move") {
    const field = operation === "rotate" ? "rotation" : "width";

    return normalizePlacement({ ...current, [field]: current[field] + direction * step * (field === "width" ? 0.5 : 1) });
  }

  const horizontal = key === "ArrowLeft" || key === "ArrowRight";
  const field = horizontal ? "x" : "y";

  return normalizePlacement({ ...current, [field]: current[field] + direction * step / (horizontal ? frame.width : frame.height) * 100 });
}

function center(start: Placement, frame: Frame): Point {
  return {
    x: frame.left + (start.x * frame.width) / 100,
    y: frame.top + (start.y * frame.height) / 100,
  };
}

function resize(
  start: Placement,
  point: Point,
  frame: Frame,
  ratio: number,
  operation: Operation,
): Placement {
  const origin = center(start, frame);
  const angle = (start.rotation * Math.PI) / 180;

  const cos = Math.cos(angle),
    sin = Math.sin(angle);

  const sx = operation.endsWith("w") ? -1 : 1;
  const sy = operation.includes("-n") ? -1 : 1;
  const width = (start.width * frame.width) / 100;
  const height = width / ratio;
  const vector = { x: sx * width, y: sy * height };

  const anchor = {
    x: origin.x - (vector.x * cos - vector.y * sin) / 2,
    y: origin.y - (vector.x * sin + vector.y * cos) / 2,
  };

  const dx = point.x - anchor.x,
    dy = point.y - anchor.y;

  const local = { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };

  const scale =
    (local.x * vector.x + local.y * vector.y) /
    (width * width + height * height);

  const nextWidth = Math.max(2, Math.min(100, start.width * scale));
  const factor = nextWidth / start.width;

  return normalizePlacement({
    ...start,
    width: nextWidth,
    x:
      ((anchor.x +
        ((vector.x * cos - vector.y * sin) * factor) / 2 -
        frame.left) /
        frame.width) *
      100,
    y:
      ((anchor.y +
        ((vector.x * sin + vector.y * cos) * factor) / 2 -
        frame.top) /
        frame.height) *
      100,
  });
}

export function transformPlacement(
  start: Placement,
  from: Point,
  to: Point,
  frame: Frame,
  ratio: number,
  operation: Operation,
  snap: boolean,
): Placement {
  if (operation === "move") {
    return normalizePlacement({
      ...start,
      x: start.x + ((to.x - from.x) / frame.width) * 100,
      y: start.y + ((to.y - from.y) / frame.height) * 100,
    });
  }

  if (operation !== "rotate") {
    return resize(start, to, frame, ratio, operation);
  }

  const origin = center(start, frame);

  const delta =
    Math.atan2(to.y - origin.y, to.x - origin.x) -
    Math.atan2(from.y - origin.y, from.x - origin.x);

  const rotation = start.rotation + (delta * 180) / Math.PI;

  return normalizePlacement({
    ...start,
    rotation: snap ? Math.round(rotation / 15) * 15 : rotation,
  });
}
