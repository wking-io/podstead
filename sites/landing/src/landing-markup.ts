import stills from "./generated/artwork-stills.json" with { type: "json" };
import { resourceNavigation } from "./navigation.ts";
import { startButton, wordmark } from "./artwork.ts";
import { artworks, defaultLayout } from "./layout-settings.ts";
import type { LayoutMode } from "./layout-settings.ts";

const layoutMedia: Record<LayoutMode, string> = {
  desktop: "(min-width: 761px)",
  mobile: "(max-width: 760px)",
};

function profileRules(mode: LayoutMode) {
  const profile = defaultLayout.profiles[mode];

  if (!profile) {
    throw new Error(`Missing ${mode} layout profile`);
  }

  const drawings = artworks.map(({ id, selector }) => {
    const placement = profile.drawings[id];

    return `${selector} { --art-left: ${placement.x}%; --art-top: ${placement.y}%; --art-width: ${placement.width}%; --art-rotation: ${placement.rotation}deg; }`;
  });

  return `@media ${layoutMedia[mode]} {
.landing { --stage-width: ${profile.viewport.width}; --stage-height: ${profile.viewport.height}; }
${drawings.join("\n")}
}`;
}

export const landingLayout = `<style>${profileRules("desktop")}\n${profileRules("mobile")}</style>`;

export const landingStills = `<style>${artworks
  .map(({ id, selector }) => `${selector} { --still: url("${stills[id]}"); }`)
  .join("\n")}</style>`;

export const landingMarkup = `
  <main class="landing" id="main" data-node-id="2308:535">
    <button type="button" class="pencil-toggle" aria-label="Draw on page" aria-pressed="false" hidden>
      <span class="pencil-toggle-fill" aria-hidden="true"></span>
    </button>
    <div class="landing-stage">
      <div class="landing-design">
        <canvas class="agent-art" role="img" aria-label="Hand-drawn robot with lettering: Agent first."></canvas>
        <div class="sink-art" role="img" aria-label="Hand-drawn kitchen sink with running water and lettering: Every feature you need."></div>
        <h1 class="wordmark-heading"><span class="sr-only">Podstead</span>${wordmark}</h1>
        <div class="start-wrap">${startButton}</div>
        <button type="button" class="reaper-trigger" aria-label="Swing the scythe — Slash your hosting costs"><span class="reaper-art" aria-hidden="true"></span></button>
        <button type="button" class="cloud-trigger" aria-label="Change the colour theme — Your podcast, your control"><span class="cloud-art" aria-hidden="true"></span></button>
      </div>
    </div>
    <p class="sr-only" id="start-help">Copy a setup prompt to use with your coding agent.</p>
  </main>
  <footer class="site-footer">
    <span class="footer-divider" aria-hidden="true"></span>
    <p class="footer-copyright"><span class="sr-only">Podstead © <span data-footer-year>${new Date().getFullYear()}</span></span><span class="footer-lettering" aria-hidden="true"></span></p>
    ${resourceNavigation}
  </footer>
  <span class="sr-only" id="copy-status" role="status" aria-atomic="true"></span>
`;
