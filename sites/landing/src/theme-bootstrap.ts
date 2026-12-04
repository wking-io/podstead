import type { Theme } from "./themes";

export function applyTheme(theme: Theme) {
  const root = document.documentElement;

  root.dataset.theme = theme.id;
  root.style.backgroundColor = theme.colors.background;

  for (const [role, color] of Object.entries(theme.colors)) {
    root.style.setProperty(`--theme-${role}`, color);
  }

  root.style.setProperty("--theme-pencil-cursor", `url("/themes/${theme.id}/pencil-cursor.svg")`);

  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme.colors.background);
  document
    .querySelector('link[rel="icon"]')
    ?.setAttribute("href", `/themes/${theme.id}/favicon.svg`);
  root.dispatchEvent(new Event("themechange"));
}

export function initializeTheme(themes: Array<Theme>) {
  let theme = themes[0];

  try {
    const previous = localStorage.getItem("podstead:theme");

    if (previous !== null) {
      const others = themes.slice(1).filter((candidate) => candidate.id !== previous);
      theme = others[Math.floor(Math.random() * others.length)];
    }

    localStorage.setItem("podstead:theme", theme.id);
  } catch {
    theme = themes[0];
  }

  applyTheme(theme);
}
