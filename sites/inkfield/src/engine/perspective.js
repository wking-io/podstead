export function projectFace([topLeft, topRight, bottomRight, bottomLeft]) {
  const [x0, y0] = topLeft;
  const [x1, y1] = topRight;
  const [x2, y2] = bottomRight;
  const [x3, y3] = bottomLeft;

  const dx1 = x1 - x2,
    dx2 = x3 - x2,
    dx3 = x0 - x1 + x2 - x3;

  const dy1 = y1 - y2,
    dy2 = y3 - y2,
    dy3 = y0 - y1 + y2 - y3;

  const determinant = dx1 * dy2 - dx2 * dy1;

  if (Math.abs(determinant) < 1e-8)
    {throw new Error("The face must have an area");}

  const g = (dx3 * dy2 - dx2 * dy3) / determinant;
  const h = (dx1 * dy3 - dx3 * dy1) / determinant;

  const a = x1 - x0 + g * x1,
    b = x3 - x0 + h * x3;

  const d = y1 - y0 + g * y1,
    e = y3 - y0 + h * y3;

  return ([u, v]) => {
    const denominator = g * u + h * v + 1;

    return [
      (a * u + b * v + x0) / denominator,
      (d * u + e * v + y0) / denominator,
    ];
  };
}
