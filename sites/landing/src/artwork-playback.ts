import {
  renderCloud,
  renderReaper,
  renderRunningSink,
  renderGithubIcon,
  renderDocsIcon,
  renderSourceLabel,
  renderDocsLabel,
  renderFooterCopyright,
  renderFooterDivider,
} from "@podstead/inkfield";
import { createAgentPreview } from "./agent-preview";
import { createReaperSlash } from "./reaper-slash";
import { createSketchPreview } from "./sketch-preview";
import { defaultRecipe } from "./sketch-settings";
import { prepareArtworkFrames } from "./prepared-artwork";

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
  const prepared = prepareArtworkFrames();

  for (const drawing of [
    { name: "github", selector: ".github-icon", render: renderGithubIcon, frames: 3, rate: 1 },
    { name: "docs", selector: ".docs-icon", render: renderDocsIcon, frames: 3, rate: 1 },
    {
      name: "sourceLabel",
      selector: ".source-label",
      render: renderSourceLabel,
      frames: 3,
      rate: 1,
    },
    { name: "docsLabel", selector: ".docs-label", render: renderDocsLabel, frames: 3, rate: 1 },
    {
      name: "footerDivider",
      selector: ".footer-divider",
      render: renderFooterDivider,
      frames: 3,
      rate: 1,
    },
    { name: "reaper", selector: ".reaper-art", render: renderReaper, frames: 3, rate: 1 },
    { name: "sink", selector: ".sink-art", render: renderRunningSink, frames: 12, rate: 2 },
    { name: "cloud", selector: ".cloud-art", render: renderCloud, frames: 3, rate: 1 },
  ] as const) {
    const node = artwork(drawing.selector);

    const preview = createSketchPreview(
      document.querySelectorAll<HTMLElement>(drawing.selector),
      node,
      (seed) => {
        node.dataset.seed = seed;
      },
      drawing.render,
      { frames: drawing.frames, rate: drawing.rate },
    );

    void prepared.then((frames) =>
      preview.update(recipe.settings, recipe.boil, frames?.[drawing.name]),
    );
  }

  artwork("[data-footer-year]").textContent = String(new Date().getFullYear());
  const copyright = artwork(".footer-lettering");

  const copyrightPreview = createSketchPreview(
    document.querySelectorAll<HTMLElement>(".footer-lettering"),
    copyright,
    (seed) => {
      copyright.dataset.seed = seed;
    },
    renderFooterCopyright,
  );

  copyrightPreview.update(recipe.settings, recipe.boil);

  const slash = createReaperSlash(
    artwork(".reaper-art"),
    artwork<HTMLButtonElement>(".reaper-trigger"),
  );

  function syncInk() {
    const ink = recipe.followTheme
      ? getComputedStyle(document.documentElement).getPropertyValue("--theme-artwork").trim()
      : recipe.settings.ink;

    document.documentElement.style.setProperty("--sketch-ink", ink);
    agent.setInk(ink);
  }

  syncInk();
  document.documentElement.addEventListener("themechange", syncInk);
  requestAnimationFrame(() => {
    setTimeout(() => agent.update(recipe.settings, recipe.boil));
  });
  slash.update(
    recipe.settings,
    recipe.boil,
    prepared.then((frames) => frames?.slash),
  );
}
