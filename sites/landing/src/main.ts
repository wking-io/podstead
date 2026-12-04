import { initializeLandingPencil } from "./landing-pencil";
import { initializeButtonDepth } from "./button-depth";
import { initializePromptCopy } from "./button-copy";
import { initializeArtworkPlayback } from "./artwork-playback";
import { initializeThemeSwitch } from "./theme-switch";

initializeArtworkPlayback();

const setupUrl = new URL("setup.md", document.baseURI).href;

const prompt = `Help me get started with Podstead using the guide at ${setupUrl}
If it won't load, read the GitHub copy at https://raw.githubusercontent.com/wking-io/podstead/main/sites/landing/public/setup.md

If my goal is unclear, let me choose whether to try it locally, launch a new podcast, or move an existing one. Use an in-chat choice picker if available. For a hosted install, check R2 and activate it if needed and supported, after I approve usage-based billing.`;

const button = document.querySelector<HTMLButtonElement>("#start-button");

const status = document.querySelector<HTMLSpanElement>("#copy-status");

const cloud = document.querySelector<HTMLButtonElement>(".cloud-trigger");

if (!button || !status || !cloud) {
  throw new Error("Setup controls are missing.");
}

initializeThemeSwitch(cloud);

initializeButtonDepth(button);

initializePromptCopy(button, status, prompt);

const paper = document.querySelector<HTMLElement>(".landing");

if (paper) {
  initializeLandingPencil(paper);
}
