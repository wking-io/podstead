import type { Theme } from "./themes";

export function applyTheme(theme: Theme) {
  const root = document.documentElement;

  root.dataset.theme = theme.id;
  root.style.backgroundColor = theme.colors.background;

  for (const [role, color] of Object.entries(theme.colors)) {
    root.style.setProperty(`--theme-${role}`, color);
  }

  for (const image of document.querySelectorAll(".wordmark image, .button-art img")) {
    const attribute = image.tagName.toLowerCase() === "img" ? "src" : "href";
    const source = image.getAttribute(attribute);

    if (source?.startsWith("/themes/")) {
      image.setAttribute(attribute, source.replace(/^\/themes\/[^/]+\//, `/themes/${theme.id}/`));
    }
  }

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
