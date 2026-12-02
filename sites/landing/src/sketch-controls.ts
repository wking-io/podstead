import { BRUSHES, renderCloud, renderReaper, renderRunningSink } from "@podstead/inkfield";
import { defaultRecipe, persistRecipe, restoreRecipe, sketchRecipe } from "./sketch-settings";
import { createReaperSlash } from "./reaper-slash";
import { createSketchPreview } from "./sketch-preview";
import { createAgentPreview } from "./agent-preview";

const boilRanges = [
  { key: "amount", label: "Boil amount", min: 0, max: 2.5, step: 0.1 },
  { key: "fps", label: "Boil speed", min: 2, max: 12, step: 1 },
] satisfies Array<{
  key: "amount" | "fps";
  label: string;
  min: number;
  max: number;
  step: number;
}>;

const ranges = [
  { key: "width", label: "Line weight", min: 0.4, max: 2.2, step: 0.05 },
  { key: "pressure", label: "Pressure", min: 0.4, max: 1.6, step: 0.05 },
  { key: "wobble", label: "Hand drift", min: 0, max: 1.8, step: 0.05 },
  { key: "grain", label: "Paper tooth", min: 0, max: 1.5, step: 0.05 },
  { key: "textureScale", label: "Texture size", min: 0.5, max: 6, step: 0.1 },
] satisfies Array<{
  key: "width" | "pressure" | "wobble" | "grain" | "textureScale";
  label: string;
  min: number;
  max: number;
  step: number;
}>;

export const sketchControls = `
  <details class="sketch-controls" id="sketch-controls">
    <summary>Sketch controls</summary>
    <div class="sketch-panel">
      <button type="button" class="sketch-preview-button" id="inspect-sketch" aria-label="Inspect texture">
        <span class="sketch-preview" aria-hidden="true"></span>
        <span>Inspect texture ↗</span>
      </button>
      <div class="sketch-fields">
        <label class="sketch-check"><input type="checkbox" id="sketch-boil-enabled" /> Line boil</label>
        ${boilRanges.map((range) => `<div class="sketch-range"><div><label for="sketch-boil-${range.key}">${range.label}</label><output id="sketch-boil-${range.key}-value" for="sketch-boil-${range.key}" aria-hidden="true"></output></div><input type="range" id="sketch-boil-${range.key}" min="${range.min}" max="${range.max}" step="${range.step}" /></div>`).join("")}
        <p class="sketch-status" id="sketch-boil-note" hidden>Animation paused for your reduced-motion preference.</p>
        <div class="sketch-field"><label for="sketch-tool">Drawing tool</label><select id="sketch-tool">${Object.entries(
          BRUSHES,
        )
          .map(([id, brush]) => `<option value="${id}">${brush.name}</option>`)
          .join("")}</select></div>
        ${ranges.map((range) => `<div class="sketch-range"><div><label for="sketch-${range.key}">${range.label}</label><output id="sketch-${range.key}-value" for="sketch-${range.key}" aria-hidden="true"></output></div><input type="range" id="sketch-${range.key}" min="${range.min}" max="${range.max}" step="${range.step}" /></div>`).join("")}
        <label class="sketch-check"><input type="checkbox" id="sketch-theme-ink" /> Follow theme color</label>
        <div class="sketch-field sketch-color-row"><label for="sketch-ink">Ink color</label><input type="color" id="sketch-ink" /><output id="sketch-ink-value" for="sketch-ink"></output></div>
        <div class="sketch-field"><label for="sketch-seed">Seed</label><div class="sketch-seed-row"><input id="sketch-seed" maxlength="60" spellcheck="false" /><button type="button" id="sketch-new-seed" aria-label="Generate a new seed">↻</button></div></div>
        <div class="sketch-actions"><button type="button" id="sketch-reset">Reset sketch</button><button type="button" id="sketch-save">Save recipe</button><button type="button" id="sketch-load">Load recipe</button><input type="file" id="sketch-file" accept="application/json,.json" hidden /></div>
        <div class="sketch-export">
          <div class="sketch-field"><label for="sketch-paper">Export paper</label><select id="sketch-paper"><option value="ivory">Ivory</option><option value="white">White</option><option value="grey">Grey</option><option value="transparent">Transparent</option></select></div>
          <p>The page preview stays transparent.</p>
          <label class="sketch-check"><input type="checkbox" id="sketch-transparent" /> Transparent export</label>
          <div class="sketch-field"><label for="sketch-scale">Export resolution</label><select id="sketch-scale"><option value="1">1× · 900 px</option><option value="2">2× · 1800 px</option><option value="3">3× · 2700 px</option></select></div>
          <button type="button" id="sketch-export">Export PNG</button>
          <p>PNG exports a still frame.</p>
        </div>
        <p class="sketch-status" id="sketch-status" role="status">Live preview</p>
      </div>
    </div>
  </details>
  <dialog class="sketch-inspector" id="sketch-inspector" aria-labelledby="sketch-inspector-title">
    <div class="sketch-inspector-heading"><h2 id="sketch-inspector-title">Texture preview</h2><button type="button" id="close-sketch-inspector">Close</button></div>
    <div class="sketch-large-preview" role="img" aria-label="Reaper with Slash your hosting costs lettering and the current sketch settings"></div>
  </dialog>
`;

function element<T extends Element>(selector: string): T {
  const match = document.querySelector<T>(selector);

  if (!match) {
    throw new Error(`Missing sketch control: ${selector}`);
  }

  return match;
}

function download(href: string, name: string) {
  const anchor = document.createElement("a");

  anchor.href = href;
  anchor.download = name;
  anchor.click();
}

export function initializeSketchControls() {
  let recipe = restoreRecipe();
  let revision = 0;
  let importRequest = 0;
  const artwork = element<HTMLDivElement>(".reaper-art");

  const previews = document.querySelectorAll<HTMLElement>(
    ".reaper-art, .sketch-preview, .sketch-large-preview",
  );

  const status = element<HTMLParagraphElement>("#sketch-status");
  const inspector = element<HTMLDialogElement>("#sketch-inspector");
  const fileInput = element<HTMLInputElement>("#sketch-file");

  const preview = createSketchPreview(
    previews,
    artwork,
    (seed) => {
      artwork.dataset.renderRevision = String(++revision);
      artwork.dataset.seed = seed;
      status.textContent = "Preview updated";
    },
    renderReaper,
  );

  const sink = element<HTMLDivElement>(".sink-art");

  const sinkPreview = createSketchPreview(
    document.querySelectorAll<HTMLElement>(".sink-art"),
    sink,
    (seed) => {
      sink.dataset.seed = seed;
    },
    renderRunningSink,
    { frames: 12, rate: 2 },
  );

  const slash = createReaperSlash(artwork, element<HTMLButtonElement>(".reaper-trigger"));

  const agent = createAgentPreview(element<HTMLCanvasElement>(".agent-art"));
  const cloud = element<HTMLDivElement>(".cloud-art");

  const cloudPreview = createSketchPreview(
    document.querySelectorAll<HTMLElement>(".cloud-art"),
    cloud,
    (seed) => {
      cloud.dataset.seed = seed;
    },
    renderCloud,
  );

  function inkColor() {
    return recipe.followTheme
      ? getComputedStyle(document.documentElement).getPropertyValue("--theme-artwork").trim()
      : recipe.settings.ink;
  }

  function syncColor() {
    const ink = inkColor();

    document.documentElement.style.setProperty("--sketch-ink", ink);
    agent.setInk(ink);
    element<HTMLInputElement>("#sketch-ink").value = ink;
    element<HTMLOutputElement>("#sketch-ink-value").value = ink.toUpperCase();
    element<HTMLInputElement>("#sketch-theme-ink").checked = recipe.followTheme;
  }

  function syncControls() {
    element<HTMLInputElement>("#sketch-boil-enabled").checked = recipe.boil.enabled;

    for (const range of boilRanges) {
      const input = element<HTMLInputElement>(`#sketch-boil-${range.key}`);

      const value = range.key === "fps" ? `${recipe.boil.fps} fps` : recipe.boil.amount.toFixed(1);

      input.value = String(recipe.boil[range.key]);
      input.setAttribute("aria-valuetext", value);
      element<HTMLOutputElement>(`#sketch-boil-${range.key}-value`).value = value;
    }

    for (const range of ranges) {
      const input = element<HTMLInputElement>(`#sketch-${range.key}`);
      const value = recipe.settings[range.key].toFixed(2);

      input.value = String(recipe.settings[range.key]);
      input.setAttribute("aria-valuetext", value);
      element<HTMLOutputElement>(`#sketch-${range.key}-value`).value = value;
    }

    element<HTMLSelectElement>("#sketch-tool").value = recipe.settings.tool;
    element<HTMLInputElement>("#sketch-seed").value = recipe.settings.seed;
    element<HTMLSelectElement>("#sketch-paper").value = recipe.settings.paper;
    element<HTMLInputElement>("#sketch-transparent").checked = recipe.transparent;
    element<HTMLSelectElement>("#sketch-scale").value = String(recipe.scale);
    syncColor();
  }

  function draw() {
    preview.update(recipe.settings, recipe.boil);
    sinkPreview.update(recipe.settings, recipe.boil);
    cloudPreview.update(recipe.settings, recipe.boil);
    agent.update(recipe.settings, recipe.boil);
    slash.update(recipe.settings, recipe.boil);
    persistRecipe(recipe);
  }

  function updateBoil(next: Record<string, number | boolean>) {
    const parsed = sketchRecipe.safeParse({
      ...recipe,
      boil: { ...recipe.boil, ...next },
    });

    if (!parsed.success) {
      return;
    }

    importRequest++;
    recipe = parsed.data;
    syncControls();
    draw();
  }

  function update(next: Record<string, string | number | boolean>) {
    const parsed = sketchRecipe.safeParse({
      ...recipe,
      settings: { ...recipe.settings, ...next },
    });

    if (!parsed.success) {
      return;
    }

    importRequest++;
    recipe = parsed.data;
    syncControls();
    draw();
  }

  function saveRecipe() {
    const saved = {
      ...recipe,
      settings: { ...recipe.settings, ink: inkColor() },
      text: "",
      accent: false,
      freehand: [],
    };

    const url = URL.createObjectURL(
      new Blob([JSON.stringify(saved, null, 2)], { type: "application/json" }),
    );

    download(url, "reaper-recipe.json");
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = "Recipe saved";
  }

  async function loadRecipeFile() {
    const file = fileInput.files?.[0];
    const request = ++importRequest;

    if (!file) {
      return;
    }

    try {
      if (file.size > 100_000) {
        throw new Error("Recipe is too large.");
      }

      const parsed = sketchRecipe.parse(JSON.parse(await file.text()));

      if (request !== importRequest) {
        return;
      }

      recipe = parsed;
      syncControls();
      draw();
    } catch {
      if (request !== importRequest) {
        return;
      }

      status.textContent = "Choose a valid Reaper recipe (JSON).";
    }

    fileInput.value = "";
  }

  function exportPng() {
    const output = document.createElement("canvas");

    renderReaper(
      output,
      { ...recipe.settings, ink: inkColor() },
      {
        paper: recipe.transparent ? "transparent" : recipe.settings.paper,
        scale: recipe.scale,
      },
    );
    download(output.toDataURL("image/png"), "reaper.png");
    status.textContent = `PNG ready · ${output.width} × ${output.height}`;
  }

  for (const range of ranges) {
    const input = element<HTMLInputElement>(`#sketch-${range.key}`);

    input.addEventListener("input", () => update({ [range.key]: input.valueAsNumber }));
  }

  for (const range of boilRanges) {
    const input = element<HTMLInputElement>(`#sketch-boil-${range.key}`);

    input.addEventListener("input", () => updateBoil({ [range.key]: input.valueAsNumber }));
  }

  element<HTMLInputElement>("#sketch-boil-enabled").addEventListener("change", () =>
    updateBoil({
      enabled: element<HTMLInputElement>("#sketch-boil-enabled").checked,
    }),
  );

  for (const key of ["tool", "seed", "paper"]) {
    const input = element<HTMLInputElement | HTMLSelectElement>(`#sketch-${key}`);

    input.addEventListener(key === "seed" ? "input" : "change", () =>
      update({ [key]: input.value }),
    );
    input.addEventListener("blur", syncControls);
  }

  element<HTMLInputElement>("#sketch-theme-ink").addEventListener("change", () => {
    recipe.settings.ink = inkColor();
    importRequest++;
    recipe.followTheme = element<HTMLInputElement>("#sketch-theme-ink").checked;
    syncColor();
    persistRecipe(recipe);
  });
  element<HTMLInputElement>("#sketch-ink").addEventListener("input", () => {
    recipe.followTheme = false;
    update({ ink: element<HTMLInputElement>("#sketch-ink").value });
  });
  element<HTMLInputElement>("#sketch-transparent").addEventListener("change", () => {
    recipe.transparent = element<HTMLInputElement>("#sketch-transparent").checked;
    persistRecipe(recipe);
  });
  element<HTMLSelectElement>("#sketch-scale").addEventListener("change", () => {
    const parsed = sketchRecipe.safeParse({
      ...recipe,
      scale: Number(element<HTMLSelectElement>("#sketch-scale").value),
    });

    if (parsed.success) {
      recipe = parsed.data;
      persistRecipe(recipe);
    }
  });
  element("#sketch-new-seed").addEventListener("click", () =>
    update({ seed: `REAPER-${crypto.randomUUID().slice(0, 8).toUpperCase()}` }),
  );
  element("#sketch-reset").addEventListener("click", () => {
    importRequest++;
    recipe = defaultRecipe();
    syncControls();
    draw();
  });
  element("#sketch-save").addEventListener("click", saveRecipe);
  element("#sketch-load").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    void loadRecipeFile();
  });
  element("#sketch-export").addEventListener("click", exportPng);
  element("#inspect-sketch").addEventListener("click", () => inspector.showModal());
  element("#close-sketch-inspector").addEventListener("click", () => inspector.close());
  inspector.addEventListener("close", () => element<HTMLButtonElement>("#inspect-sketch").focus());
  document.documentElement.addEventListener("themechange", syncColor);
  syncControls();
  draw();
}
