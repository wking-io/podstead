import { createButtonLabel } from "./button-label";

type CopyState =
  | { status: "ready" }
  | { status: "copying"; request: number }
  | { status: "copied"; timeout: ReturnType<typeof setTimeout> }
  | { status: "failed" };

function copySelection(prompt: string) {
  const focused = document.querySelector<HTMLElement>(":focus");
  const field = document.createElement("textarea");

  field.value = prompt;
  field.className = "sr-only";
  field.tabIndex = -1;
  field.setAttribute("aria-hidden", "true");
  document.body.append(field);

  try {
    field.focus({ preventScroll: true });
    field.select();

    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();

    focused?.focus({ preventScroll: true });
  }
}

export function initializePromptCopy(
  button: HTMLButtonElement,
  status: HTMLElement,
  prompt: string,
) {
  const showLabel = createButtonLabel(button);
  const hover = matchMedia("(hover: hover)");
  let state: CopyState = { status: "ready" };
  let requestSequence = 0;

  function render() {
    if (state.status === "copied") {
      showLabel("Prompt copied");
    } else if (state.status === "failed") {
      showLabel("Copy failed — retry");
    } else if (
      state.status === "copying" ||
      (hover.matches && button.matches(":hover")) ||
      button.matches(":focus-visible")
    ) {
      showLabel("Copy set up prompt");
    } else {
      showLabel("Get Started For Free");
    }
  }

  function reset() {
    if (state.status === "copied") {
      clearTimeout(state.timeout);
    }

    state = { status: "ready" };
    status.textContent = "";
    button.removeAttribute("aria-busy");
    render();
  }

  function isCurrent(request: number) {
    return state.status === "copying" && state.request === request;
  }

  function complete(request: number, copied: boolean) {
    if (!isCurrent(request)) {
      return;
    }

    state = copied ? { status: "copied", timeout: setTimeout(reset, 5000) } : { status: "failed" };
    status.textContent = copied ? "Prompt copied" : "Could not copy the prompt. Try again.";
    button.removeAttribute("aria-busy");
    render();
  }

  async function copy() {
    if (state.status === "copying") {
      return;
    }

    reset();
    const request = ++requestSequence;

    state = { status: "copying", request };
    button.setAttribute("aria-busy", "true");
    render();

    try {
      await navigator.clipboard.writeText(prompt);
      complete(request, true);
    } catch {
      if (isCurrent(request)) {
        complete(request, copySelection(prompt));
      }
    }
  }

  for (const event of ["pointerenter", "pointerleave", "focus", "blur"]) {
    button.addEventListener(event, render);
  }

  button.addEventListener("click", () => {
    void copy();
  });
  window.addEventListener("pagehide", reset);
}
