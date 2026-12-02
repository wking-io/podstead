import { artworks, currentLayoutMode, defaultLayout } from "./layout-settings";

function applyLayout() {
  const profile = defaultLayout.profiles[currentLayoutMode()];

  for (const drawing of artworks) {
    const node = document.querySelector<HTMLElement>(drawing.selector);

    if (!node) {
      throw new Error(`Missing artwork: ${drawing.id}`);
    }

    node.classList.toggle("artwork-fixed", Boolean(profile));

    if (profile) {
      const placement = profile.drawings[drawing.id];
      node.style.setProperty("--art-left", `${placement.x}%`);
      node.style.setProperty("--art-top", `${placement.y}%`);
      node.style.setProperty("--art-width", `${placement.width}%`);
      node.style.setProperty("--art-rotation", `${placement.rotation}deg`);
    }
  }
}

export function initializeArtworkLayout() {
  const breakpoint = matchMedia("(max-width: 760px)");

  applyLayout();
  breakpoint.addEventListener("change", applyLayout);
}
