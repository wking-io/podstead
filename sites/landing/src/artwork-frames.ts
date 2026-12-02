import {
  renderCloud,
  renderReaper,
  renderReaperSlash,
  renderRunningSink,
} from "@podstead/inkfield";
import { defaultRecipe } from "./sketch-settings";

export const artworkFrames = {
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
