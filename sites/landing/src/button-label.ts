export function createButtonLabel(button: HTMLButtonElement) {
  const label = button.querySelector<HTMLElement>(".button-label");
  const initial = label?.querySelector<HTMLElement>(".button-label-text");

  if (!label || !initial) {
    throw new Error("The button label is missing.");
  }

  const labelWindow = label;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const timing = { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
  let current = initial;
  let outgoing: HTMLElement | undefined;

  reducedMotion.addEventListener("change", () => {
    if (reducedMotion.matches) {
      outgoing?.remove();
      current.getAnimations().forEach((animation) => animation.cancel());
    }
  });

  return (text: string) => {
    if (current.textContent === text) {
      return;
    }

    const previous = current;
    const transform = getComputedStyle(previous).transform;

    outgoing?.remove();
    previous.getAnimations().forEach((animation) => animation.cancel());
    current = document.createElement("span");
    current.className = "button-label-text";
    current.textContent = text;
    button.setAttribute("aria-label", text);

    if (reducedMotion.matches) {
      labelWindow.replaceChildren(current);

      return;
    }

    labelWindow.append(current);
    outgoing = previous;
    previous.animate([{ transform }, { transform: "translateY(-110%)" }], timing).onfinish = () =>
      previous.remove();
    current.animate([{ transform: "translateY(110%)" }, { transform: "translateY(0)" }], timing);
  };
}
