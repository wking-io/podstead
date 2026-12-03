import stills from "./generated/artwork-stills.json" with { type: "json" };
import { startButton, wordmark } from "./artwork.ts";
import { defaultLayout } from "./layout-settings.ts";
import type { ArtworkId } from "./layout-settings.ts";

function artworkStyle(id: ArtworkId) {
  const placement = defaultLayout.profiles.desktop?.drawings[id];

  const layout = placement
    ? `--art-left: ${placement.x}%; --art-top: ${placement.y}%; --art-width: ${placement.width}%; --art-rotation: ${placement.rotation}deg; `
    : "";

  return `style="${layout}--still: url('${stills[id]}')"`;
}

export const landingPreloads = Object.values(stills)
  .map((still) => `<link rel="preload" href="${still}" as="image" fetchpriority="high" crossorigin />`)
  .join("\n    ");

export const landingMarkup = `
  <main class="landing" id="main" data-node-id="2308:535">
    <div class="top-artworks">
      <canvas class="agent-art" role="img" aria-label="Hand-drawn robot with lettering: Agent first." ${artworkStyle("agent")}></canvas>
      <div class="sink-art" role="img" aria-label="Hand-drawn kitchen sink with running water and lettering: Every feature you need." ${artworkStyle("sink")}></div>
    </div>
    <h1 class="wordmark-heading"><span class="sr-only">Podstead</span>${wordmark}</h1>
    <div class="start-wrap">${startButton}</div>
    <div class="bottom-artworks">
      <button type="button" class="reaper-trigger" aria-label="Swing the scythe — Slash your hosting costs" ${artworkStyle("reaper")}><span class="reaper-art" aria-hidden="true"></span></button>
      <div class="cloud-art" role="img" aria-label="Hand-drawn cloud listening to a cassette player: Your podcast, your control." ${artworkStyle("cloud")}></div>
    </div>
    <p class="sr-only" id="start-help">Copy a setup prompt to use with your coding agent.</p>
  </main>
  <span class="sr-only" id="copy-status" role="status" aria-atomic="true"></span>
`;
