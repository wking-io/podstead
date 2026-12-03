import { applyTheme } from "./theme-bootstrap";
import { themes } from "./themes";

function rememberTheme(id: string) {
  try {
    localStorage.setItem("podstead:theme", id);

    return true;
  } catch {
    return false;
  }
}

export function initializeThemeSwitch(trigger: HTMLButtonElement) {
  trigger.addEventListener("click", () => {
    const current = themes.findIndex((theme) => theme.id === document.documentElement.dataset.theme);
    const next = themes[(current + 1) % themes.length];

    applyTheme(next);
    rememberTheme(next.id);
  });
}
