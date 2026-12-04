import {
  createLandingAgent,
  RESTING_EYES,
  renderCloud,
  renderGithubIcon,
  renderDocsIcon,
  renderSourceLabel,
  renderDocsLabel,
  renderFooterDivider,
  renderReaper,
  renderReaperSlash,
  renderRunningSink,
} from "@podstead/inkfield";
import { restingHead } from "./agent-preview";
import { defaultRecipe } from "./sketch-settings";

export const artworkFrames = {
  github: { render: renderGithubIcon, frames: 3, rate: 1, scale: 1 },
  docs: { render: renderDocsIcon, frames: 3, rate: 1, scale: 1 },
  sourceLabel: { render: renderSourceLabel, frames: 3, rate: 1, scale: 1 },
  docsLabel: { render: renderDocsLabel, frames: 3, rate: 1, scale: 1 },
  footerDivider: { render: renderFooterDivider, frames: 3, rate: 1, scale: 1 },
  reaper: { render: renderReaper, frames: 3, rate: 1, scale: 1 },
  sink: { render: renderRunningSink, frames: 12, rate: 2, scale: 1 },
  cloud: { render: renderCloud, frames: 3, rate: 1, scale: 1 },
  slash: { render: renderReaperSlash, frames: 16, rate: 1, scale: 0.8 },
};

export function drawArtworkFrame(
  canvas: HTMLCanvasElement,
  name: keyof typeof artworkFrames,
  frame: number,
) {
  const recipe = defaultRecipe();
  const drawing = artworkFrames[name];

  return drawing.render(
    canvas,
    { ...recipe.settings, ink: "#000000", paper: "transparent" },
    {
      paper: "transparent",
      scale: drawing.scale,
      boilFrame: Math.floor(frame / drawing.rate) % 3,
      motionFrame: frame,
      boilAmount: recipe.boil.amount,
      slashProgress: frame / 15,
    },
  );
}

export function drawAgentStill(canvas: HTMLCanvasElement) {
  const recipe = defaultRecipe();

  createLandingAgent(canvas, recipe.settings, {
    ink: "#000000",
    boilAmount: recipe.boil.amount,
  }).render(restingHead.yaw, restingHead.pitch, RESTING_EYES, 0);
}
