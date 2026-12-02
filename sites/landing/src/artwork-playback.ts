import { renderCloud, renderReaper, renderRunningSink } from "@podstead/inkfield";
import { createAgentPreview } from "./agent-preview";
import { createReaperSlash } from "./reaper-slash";
import { createSketchPreview } from "./sketch-preview";
import { defaultRecipe } from "./sketch-settings";

function artwork<T extends HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);

  if (!node) {
    throw new Error(`Missing artwork: ${selector}`);
  }

  return node;
}

export function initializeArtworkPlayback() {
  const recipe = defaultRecipe();
  const agent = createAgentPreview(artwork<HTMLCanvasElement>(".agent-art"));

  for (const drawing of [
    { selector: ".reaper-art", render: renderReaper, frames: 3, rate: 1 },
    { selector: ".sink-art", render: renderRunningSink, frames: 12, rate: 2 },
    { selector: ".cloud-art", render: renderCloud, frames: 3, rate: 1 },
  ]) {
    const node = artwork(drawing.selector);

    const preview = createSketchPreview(
      document.querySelectorAll<HTMLElement>(drawing.selector),
      node,
      (seed) => { node.dataset.seed = seed; },
      drawing.render,
      { frames: drawing.frames, rate: drawing.rate },
    );

    preview.update(recipe.settings, recipe.boil);
  }

  const slash = createReaperSlash(artwork(".reaper-art"), artwork<HTMLButtonElement>(".reaper-trigger"));

  function syncInk() {
    const ink = recipe.followTheme
      ? getComputedStyle(document.documentElement).getPropertyValue("--theme-artwork").trim()
      : recipe.settings.ink;

    document.documentElement.style.setProperty("--sketch-ink", ink);
    agent.setInk(ink);
  }

  syncInk();
  document.documentElement.addEventListener("themechange", syncInk);
  agent.update(recipe.settings, recipe.boil);
  slash.update(recipe.settings, recipe.boil);
}
