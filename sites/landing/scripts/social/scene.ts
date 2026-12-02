import {
  createLandingAgent,
  renderCloud,
  renderReaper,
  renderRunningSink,
} from "@podstead/inkfield";
import { wordmark } from "../../src/artwork";
import { defaultRecipe } from "../../src/sketch-settings";
import { themes } from "../../src/themes";

const recipe = defaultRecipe();

const theme = themes[0];

const duration = 6000;

let drawFrame: ((milliseconds: number) => void) | undefined;

function drawingCanvas(name: string) {
  const canvas = document.createElement("canvas");

  canvas.className = `social-${name}`;
  document.querySelector(".social-scene")?.append(canvas);

  return canvas;
}

function cachedDrawing(name: string, renderer: typeof renderReaper, count: number, rate = 1) {
  const target = drawingCanvas(name);
  const context = target.getContext("2d");

  if (!context) {
    throw new Error(`Cannot draw ${name}.`);
  }

  const frames = Array.from({ length: count }, (_, frame) => {
    const canvas = document.createElement("canvas");

    renderer(
      canvas,
      { ...recipe.settings, ink: theme.colors.artwork },
      {
        paper: "transparent",
        scale: 1,
        boilFrame: Math.floor(frame / rate) % 3,
        motionFrame: frame,
        boilAmount: recipe.boil.amount,
      },
    );

    return canvas;
  });

  target.width = frames[0].width;
  target.height = frames[0].height;

  return (seconds: number) => {
    const frame = Math.floor(seconds * recipe.boil.fps * rate) % count;

    context.clearRect(0, 0, target.width, target.height);
    context.drawImage(frames[frame], 0, 0);
  };
}

function blink(seconds: number) {
  const distance = Math.min(Math.abs(seconds - 1.8), Math.abs(seconds - 4.8));

  return distance < 0.12 ? (1 + Math.cos((distance / 0.12) * Math.PI)) / 2 : 0;
}

export async function prepareSocialScene() {
  document.documentElement.style.setProperty("--social-background", theme.colors.background);
  document.body.innerHTML = `<main class="social-scene"><div class="social-wordmark">${wordmark}</div></main>`;

  const robot = createLandingAgent(drawingCanvas("agent"), recipe.settings, {
    ink: theme.colors.artwork,
    boilAmount: recipe.boil.amount,
  });

  const reaper = cachedDrawing("reaper", renderReaper, 3);
  const sink = cachedDrawing("sink", renderRunningSink, 12, 2);
  const cloud = cachedDrawing("cloud", renderCloud, 3);

  await Promise.all(
    Array.from(document.querySelectorAll(".wordmark image"), async (node) => {
      const image = new Image();

      image.src = node.getAttribute("href") ?? "";
      await image.decode();
    }),
  );

  drawFrame = (milliseconds) => {
    const seconds = (((milliseconds % duration) + duration) % duration) / 1000;
    const phase = (seconds / 6) * Math.PI * 2;

    robot.render(
      24 + 18 * Math.sin(phase),
      -12 + 7 * Math.sin(phase * 2),
      {
        blink: blink(seconds),
        gazeX: 0.15 * Math.sin(phase),
        gazeY: 0.05 * Math.sin(phase * 2),
      },
      Math.floor(seconds * recipe.boil.fps) % 3,
    );
    reaper(seconds);
    sink(seconds);
    cloud(seconds);
  };

  drawFrame(0);
}

export function renderSocialFrame(milliseconds: number) {
  if (!drawFrame || !Number.isFinite(milliseconds)) {
    throw new Error("Prepare the social scene and provide a finite frame time.");
  }

  drawFrame(milliseconds);
}
