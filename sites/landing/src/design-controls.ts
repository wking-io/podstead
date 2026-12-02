import { applyTheme } from "./theme-bootstrap";
import { themes } from "./themes";
import { initializeSketchControls, sketchControls } from "./sketch-controls";
import { initializeLayoutControls, layoutControls } from "./layout-controls";

export const designControls = `
  <aside class="design-controls" aria-label="Design controls">
    <div class="theme-switcher" role="group" aria-label="Theme preview">
      <button id="previous-theme" type="button" aria-label="Previous theme">‹</button>
      <label class="sr-only" for="theme-select">Theme</label>
      <select id="theme-select">${themes.map((theme) => `<option value="${theme.id}">${theme.name}</option>`).join("")}</select>
      <button id="next-theme" type="button" aria-label="Next theme">›</button>
    </div>
    ${sketchControls}
    ${layoutControls}
  </aside>
`;

export function initializeDesignControls() {
  const select = document.querySelector<HTMLSelectElement>("#theme-select");

  if (!select) {
    throw new Error("The theme selector is missing.");
  }

  const picker = select;

  picker.value = document.documentElement.dataset.theme ?? "original";

  function chooseTheme(id: string) {
    const theme = themes.find((candidate) => candidate.id === id);

    if (!theme) {
      return;
    }

    picker.value = theme.id;
    applyTheme(theme);

    try {
      localStorage.setItem("podstead:theme-choice", theme.id);
      localStorage.setItem("podstead:theme", theme.id);
    } catch {
      return;
    }
  }

  function stepTheme(direction: number) {
    const index = themes.findIndex((theme) => theme.id === picker.value);

    chooseTheme(themes[(index + direction + themes.length) % themes.length].id);
  }

  picker.addEventListener("change", () => chooseTheme(picker.value));
  document
    .querySelector("#previous-theme")
    ?.addEventListener("click", () => stepTheme(-1));
  document
    .querySelector("#next-theme")
    ?.addEventListener("click", () => stepTheme(1));
  initializeSketchControls();
  initializeLayoutControls();
}
