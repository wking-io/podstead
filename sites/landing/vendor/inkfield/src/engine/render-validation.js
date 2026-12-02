import { isString } from "effect/Predicate";

function renderDimensions(scene, scale) {
  if (!Number.isFinite(scale)) {
    throw new Error("Scale must be finite");
  }

  if (
    !Number.isFinite(scene.width) ||
    !Number.isFinite(scene.height) ||
    scene.width <= 0 ||
    scene.height <= 0 ||
    scene.width > 4096 ||
    scene.height > 4096
  ) {
    throw new Error("Scene dimensions must be between 0 and 4096");
  }

  const width = Math.round(scene.width * scale);
  const height = Math.round(scene.height * scale);

  if (width * height > 20_000_000) {
    throw new Error("Render exceeds the 20 megapixel limit");
  }

  return { width, height };
}

function validSeed(seed) {
  return Number.isInteger(seed) && seed >= 0 && seed <= 4_294_967_295;
}

function validateTracing(mark) {
  const tracing = mark.retrace;

  if (tracing === undefined) {
    return;
  }

  if (
    !validSeed(tracing.seed) ||
    !validSeed(tracing.guideSeed) ||
    !Number.isFinite(tracing.amount) ||
    tracing.amount < 0 ||
    tracing.amount > 2.5
  ) {
    throw new Error(`Invalid pen tracing: ${mark.id}`);
  }
}

function validateStrokeDimensions(mark) {
  if (
    mark.width !== undefined &&
    (!Number.isFinite(mark.width) || mark.width <= 0 || mark.width > 200)
  ) {
    throw new Error(`Invalid width: ${mark.id}`);
  }

  if (
    mark.pressure !== undefined &&
    (!Number.isFinite(mark.pressure) || mark.pressure <= 0 || mark.pressure > 4)
  ) {
    throw new Error(`Invalid pressure: ${mark.id}`);
  }
}

function validPoint(point) {
  return Array.isArray(point) && point.length >= 2 && point.every(Number.isFinite);
}

function validateMark(mark, ids) {
  validateTracing(mark);

  if (!isString(mark.id) || !mark.id || ids.has(mark.id)) {
    throw new Error("Every mark needs a unique, non-empty id");
  }

  ids.add(mark.id);

  if (!["stroke", "fill"].includes(mark.kind)) {
    throw new Error(`Unknown mark kind: ${mark.kind}`);
  }

  if (!Array.isArray(mark.points) || mark.points.length < 1 || !mark.points.every(validPoint)) {
    throw new Error(`Invalid points: ${mark.id}`);
  }

  validateStrokeDimensions(mark);
}

export function validateScene(scene, scale) {
  const dimensions = renderDimensions(scene, scale);
  const ids = new Set();

  for (const mark of scene.marks) {
    validateMark(mark, ids);
  }

  return dimensions;
}
