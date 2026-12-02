/** Flatten the absolute M/L/C/Z subset used by the supplied illustration.
 * This imports geometry only: no markup, styles, scripts, or external resources.
 * Subpaths remain separate so the art layer can assign fills and cutouts.
 */
export function pathContours(d, step = 0.5) {
  if (typeof d !== "string" || !Number.isFinite(step) || step <= 0)
    {throw new Error("Expected a path string and positive sampling step");}

  const tokens =
    d.match(/[A-Za-z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g) || [];

  const contours = [];

  let i = 0,
    command,
    cursor = [0, 0],
    first,
    current;

  const number = () => {
    if (i >= tokens.length || /^[A-Za-z]$/.test(tokens[i]))
      {throw new Error("Incomplete SVG path");}

    const n = Number(tokens[i++]);

    if (!Number.isFinite(n) || Math.abs(n) > 1e6)
      {throw new Error("Invalid SVG coordinate");}

    return n;
  };

  const finish = () => {
    if (current?.points.length) {contours.push(current);}

    current = null;
  };

  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) {command = tokens[i++];}

    if (!["M", "L", "C", "Z"].includes(command))
      {throw new Error(`Unsupported path command: ${command}`);}

    if (command === "M") {
      finish();
      cursor = [number(), number()];
      first = [...cursor];
      current = { points: [[...cursor]], closed: false };
      command = "L";
    } else if (command === "Z") {
      if (!current) {throw new Error("Close command needs a contour");}

      current.closed = true;
      cursor = [...first];
      finish();
      command = null;
    } else {
      if (!current) {throw new Error("Path must begin with M");}

      if (command === "L") {
        cursor = [number(), number()];
        current.points.push([...cursor]);
      } else {
        const a = cursor,
          b = [number(), number()],
          c = [number(), number()],
          e = [number(), number()];

        const length =
          Math.hypot(b[0] - a[0], b[1] - a[1]) +
          Math.hypot(c[0] - b[0], c[1] - b[1]) +
          Math.hypot(e[0] - c[0], e[1] - c[1]);

        const count = Math.max(2, Math.ceil(length / step));

        if (count > 200_000) {throw new Error("Curve is too large");}

        for (let k = 1; k <= count; k++) {
          const t = k / count,
            u = 1 - t;

          current.points.push(
            [0, 1].map(
              (axis) =>
                u * u * u * a[axis] +
                3 * u * u * t * b[axis] +
                3 * u * t * t * c[axis] +
                t * t * t * e[axis],
            ),
          );
        }

        cursor = e;
      }
    }
  }

  finish();

  return contours;
}
