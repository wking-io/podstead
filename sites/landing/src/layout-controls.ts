import { saveLayout } from "./layout-settings";
import { createLayoutStage } from "./layout-stage";
import { restoreRecipe } from "./sketch-settings";

export const layoutControls = `
  <details class="sketch-controls" id="layout-controls">
    <summary>Arrange drawings</summary>
  </details>
  <dialog id="layout-copy-dialog" class="layout-copy-dialog" aria-labelledby="layout-copy-title">
    <h2 id="layout-copy-title">Send layout to your agent</h2>
    <p>Copy this text and paste it into this chat.</p>
    <label class="sr-only" for="layout-copy-text">Layout handoff</label><textarea id="layout-copy-text" rows="12" readonly></textarea>
    <button type="button" id="layout-copy-close">Done</button>
  </dialog>
`;

function required<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);

  if (!element) {
    throw new Error(`Missing layout control: ${selector}`);
  }

  return element;
}

export function initializeLayoutControls() {
  const details = required<HTMLDetailsElement>("#layout-controls");
  const dialog = required<HTMLDialogElement>("#layout-copy-dialog");
  const toolbar = document.createElement("div");
  toolbar.className = "layout-toolbar";
  toolbar.hidden = true;
  toolbar.innerHTML = '<button type="button" id="layout-copy">Copy for agent</button><button type="button" id="layout-done">Close</button><span class="sr-only" id="layout-status" role="status"></span>';
  document.body.append(toolbar, dialog);
  const copyButton = required<HTMLButtonElement>("#layout-copy");
  const status = required<HTMLElement>("#layout-status");
  let revision = 0;
  let request = 0;
  let copyState: { status: "idle" } | { status: "copying"; request: number } = { status: "idle" };

  const stage = createLayoutStage((changed) => {
    if (changed) {
      revision++;
      status.textContent = "Layout changed";

      if (copyState.status === "idle") {
        copyButton.textContent = "Copy for agent";
      }
    }
  });

  function handoff() {
    return {
      format: "podstead-design-handoff",
      version: 1,
      theme: document.documentElement.dataset.theme ?? "original",
      layout: stage.snapshot(),
      sketch: restoreRecipe(),
    };
  }

  function currentCopy(id: number) {
    return copyState.status === "copying" && copyState.request === id;
  }

  async function copyForAgent() {
    if (copyState.status === "copying") {
      return;
    }

    const id = ++request;
    copyState = { status: "copying", request: id };
    const savedRevision = revision;
    const text = `Make this Podstead design permanent in sites/landing. Set defaultLayout in src/layout-settings.ts from layout below; retain separate desktop (over 760px) and mobile profiles. Positions are drawing centers as percentages of the landing element; width is a percentage of its width, and rotation is degrees. Also apply the included theme and sketch settings as defaults.\n\n${JSON.stringify(handoff(), null, 2)}`;
    saveLayout(stage.snapshot());
    copyButton.disabled = true;
    copyButton.textContent = "Copying…";

    try {
      await navigator.clipboard.writeText(text);

      if (!currentCopy(id)) {
        return;
      }

      copyButton.textContent = savedRevision === revision ? "Copied!" : "Copy latest";
      status.textContent = savedRevision === revision
        ? "Copied. Paste into this chat to make it permanent."
        : "Copied the earlier layout. Copy again to include your latest edits.";
    } catch {
      if (!currentCopy(id)) {
        return;
      }

      copyButton.textContent = "Copy for agent";
      const field = required<HTMLTextAreaElement>("#layout-copy-text");
      field.value = text;
      dialog.showModal();
      field.focus();
      field.select();
    } finally {
      if (currentCopy(id)) {
        copyState = { status: "idle" };
        copyButton.disabled = false;
      }
    }
  }

  function closeEditor() {
    stage.close();
    saveLayout(stage.snapshot());
    copyState = { status: "idle" };
    copyButton.disabled = false;
    copyButton.textContent = "Copy for agent";
    toolbar.hidden = true;
    document.body.classList.remove("layout-compact");
    dialog.close();
  }

  details.addEventListener("toggle", () => {
    if (details.open) {
      required<HTMLDetailsElement>("#sketch-controls").open = false;
      stage.open();
      toolbar.hidden = false;
      document.body.classList.add("layout-compact");
      copyButton.focus({ preventScroll: true });
    } else {
      closeEditor();
    }
  });
  required("#layout-done").addEventListener("click", () => {
    closeEditor();
    details.open = false;
    details.querySelector("summary")?.focus();
  });
  required<HTMLDetailsElement>("#sketch-controls").addEventListener("toggle", () => {
    if (required<HTMLDetailsElement>("#sketch-controls").open) {
      details.open = false;
    }
  });
  copyButton.addEventListener("click", () => void copyForAgent());
  required("#layout-copy-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (details.open) {
      copyButton.focus();
    } else {
      details.querySelector("summary")?.focus();
    }
  });
}
