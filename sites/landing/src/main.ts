import { initializeButtonDepth } from "./button-depth";
import { initializePromptCopy } from "./button-copy";
import { initializeArtworkPlayback } from "./artwork-playback";
import { initializeArtworkLayout } from "./artwork-layout";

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
