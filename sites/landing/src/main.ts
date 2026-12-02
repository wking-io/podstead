import "./style.css";
import { startButton, wordmark } from "./artwork";
import { initializeButtonDepth } from "./button-depth";
import { designControls, initializeDesignControls } from "./design-controls";

const app = document.querySelector("#app");

if (!app) {
  throw new Error("The landing page root is missing.");
}

app.innerHTML = `
  ${designControls}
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
  <div class="toast" id="copy-status" role="status" hidden></div>
  <dialog id="copy-dialog" aria-labelledby="copy-title" aria-describedby="copy-description">
    <form method="dialog">
      <button class="dialog-close" aria-label="Close" type="submit">Close</button>
      <h2 id="copy-title">Start your podcast.</h2>
      <p id="copy-description">Copy this prompt and paste it into your coding agent.</p>
      <textarea id="prompt-text" aria-label="Setup prompt" readonly rows="5"></textarea>
      <div class="dialog-actions"><a href="/setup.md" target="_blank" rel="noopener">Read the setup guide</a><button class="dialog-done" type="submit">Done</button></div>
    </form>
  </dialog>
`;

initializeDesignControls();

const setupUrl = new URL("setup.md", document.baseURI).href;

const prompt = `Follow the documentation at ${setupUrl} to download, install, and set up my podcast with Podstead. Start by reading the guide and asking me for the details you need.`;

const button = document.querySelector<HTMLButtonElement>("#start-button");

const toast = document.querySelector<HTMLDivElement>("#copy-status");

const dialog = document.querySelector<HTMLDialogElement>("#copy-dialog");

const promptText = document.querySelector<HTMLTextAreaElement>("#prompt-text");

if (!button || !toast || !dialog || !promptText) {
  throw new Error("Setup controls are missing.");
}

initializeButtonDepth(button);

const startButtonElement = button;

const statusElement = toast;

const copyDialog = dialog;

const promptField = promptText;

type CopyState =
  | { status: "ready" }
  | { status: "copying"; request: number }
  | { status: "copied"; timeout: ReturnType<typeof setTimeout> }
  | { status: "manual" };

let copyState: CopyState = { status: "ready" };

let requestSequence = 0;

function resetCopy() {
  if (copyState.status === "copied") {
    clearTimeout(copyState.timeout);
  }

  copyState = { status: "ready" };
  statusElement.hidden = true;
  startButtonElement.removeAttribute("aria-busy");
}

function showCopied() {
  startButtonElement.removeAttribute("aria-busy");
  statusElement.textContent = "Prompt copied. Paste it into your coding agent.";
  statusElement.hidden = false;
  copyState = { status: "copied", timeout: setTimeout(resetCopy, 5000) };
}

function showManualCopy() {
  startButtonElement.removeAttribute("aria-busy");
  copyState = { status: "manual" };
  promptField.value = prompt;
  copyDialog.showModal();
  promptField.focus();
  promptField.select();
}

async function copyPrompt() {
  if (copyState.status === "copying") {
    return;
  }

  resetCopy();
  const request = ++requestSequence;
  copyState = { status: "copying", request };
  startButtonElement.setAttribute("aria-busy", "true");

  try {
    await navigator.clipboard.writeText(prompt);

    if (copyState.status !== "copying" || copyState.request !== request) {
      return;
    }

    showCopied();
  } catch {
    if (copyState.status !== "copying" || copyState.request !== request) {
      return;
    }

    showManualCopy();
  }
}

copyDialog.addEventListener("close", () => {
  resetCopy();
  startButtonElement.focus();
});

startButtonElement.addEventListener("click", () => {
  void copyPrompt();
});

window.addEventListener("pagehide", resetCopy);
