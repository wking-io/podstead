import "./style.css";
import { startButton, wordmark } from "./artwork";
import { initializeButtonDepth } from "./button-depth";
import { initializePromptCopy } from "./button-copy";
import { initializeArtworkPlayback } from "./artwork-playback";
import { initializeArtworkLayout } from "./artwork-layout";

const app = document.querySelector("#app");

if (!app) {
  throw new Error("The landing page root is missing.");
}

app.innerHTML = `
  <main class="landing" id="main" data-node-id="2308:535">
    <div class="top-artworks">
      <canvas class="agent-art" role="img" aria-label="Hand-drawn robot with lettering: Agent first."></canvas>
    <div class="sink-art" role="img" aria-label="Hand-drawn kitchen sink with running water and lettering: Every feature you need."></div>
    </div>
    <h1 class="wordmark-heading"><span class="sr-only">Podstead</span>${wordmark}</h1>
    <div class="start-wrap">${startButton}</div>
    <div class="bottom-artworks">
      <button type="button" class="reaper-trigger" aria-label="Swing the scythe — Slash your hosting costs"><span class="reaper-art" aria-hidden="true"></span></button>
      <div class="cloud-art" role="img" aria-label="Hand-drawn cloud listening to a cassette player: Your podcast, your control."></div>
    </div>
    <p class="sr-only" id="start-help">Copy a setup prompt to use with your coding agent.</p>
  </main>
  <span class="sr-only" id="copy-status" role="status" aria-atomic="true"></span>
`;

initializeArtworkLayout();

initializeArtworkPlayback();

const setupUrl = new URL("setup.md", document.baseURI).href;

const prompt = `Follow the documentation at ${setupUrl} to download, install, and set up my podcast with Podstead. Start by reading the guide and asking me for the details you need.`;

const button = document.querySelector<HTMLButtonElement>("#start-button");

const status = document.querySelector<HTMLSpanElement>("#copy-status");

if (!button || !status) {
  throw new Error("Setup controls are missing.");
}

initializeButtonDepth(button);

initializePromptCopy(button, status, prompt);
