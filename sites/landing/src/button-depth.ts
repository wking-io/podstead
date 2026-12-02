function depthRenderer(path: SVGPathElement) {
  const resting = path.getAttribute("d");
  const pressed = path.dataset.pressed;

  if (!resting || !pressed) {
    throw new Error("Button depth geometry is missing.");
  }

  const target = Array.from(pressed.matchAll(/-?\d*\.?\d+/g), (match) => Number(match[0]));

  return (progress: number) => {
    let index = 0;

    const geometry = resting.replaceAll(/-?\d*\.?\d+/g, (value) => {
      const start = Number(value);
      const end = target[index++];

      if (end === undefined) {
        throw new Error("Button depth coordinates do not match.");
      }

      return String(start + (end - start) * progress);
    });

    path.setAttribute("d", geometry);
  };
}

export function initializeButtonDepth(button: HTMLButtonElement) {
  const front = button.querySelector<HTMLElement>(".button-front");

  if (!front) {
    throw new Error("The button front face is missing.");
  }

  const face = front;

  const renderers = Array.from(
    button.querySelectorAll<SVGPathElement>("[data-pressed]"),
    depthRenderer,
  );

  let frame = 0;

  function render() {
    frame = 0;
    const offset = Number.parseFloat(getComputedStyle(face).translate) || 0;
    const progress = Math.min(1, Math.max(0, -offset / 12));

    for (const draw of renderers) {
      draw(progress);
    }

    if (face.getAnimations().some((animation) => animation.playState === "running")) {
      schedule();
    }
  }

  function schedule() {
    if (!frame) {
      frame = requestAnimationFrame(render);
    }
  }

  for (const event of ["transitionrun", "transitionend", "transitioncancel"]) {
    face.addEventListener(event, schedule);
  }

  for (const event of ["pointerdown", "pointerup", "pointercancel", "keydown", "keyup", "blur"]) {
    button.addEventListener(event, schedule);
  }

  window.addEventListener("pointerup", schedule);
}
