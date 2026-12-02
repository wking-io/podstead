import { render, BRUSHES, DEFAULTS, curve } from "./engine/index.js";
import { resolveSettings } from "./engine/renderer.js";
import { SCENES, makeScene } from "./art/scenes.js";
import { REAPER_SETTINGS } from "./art/reaper.js";
import { SINK_SETTINGS } from "./art/sink.js";

const $ = (s) => document.querySelector(s);

const state = {
  settings: { ...DEFAULTS },
  scene: "flash",
  text: "STAY A LITTLE\nSTRANGE.",
  freehand: [],
  accent: true,
};

const artwork = $("#artwork"),
  live = $("#live-stroke");

let currentScene,
  frame,
  toastTimer,
  strokeNumber = 0,
  lastStats;

const controls = [
  {
    key: "width",
    label: "Line weight",
    min: 0.4,
    max: 2.2,
    step: 0.05,
    left: "Fine",
    right: "Bold",
  },
  {
    key: "pressure",
    label: "Pressure",
    min: 0.4,
    max: 1.6,
    step: 0.05,
    left: "Light touch",
    right: "Heavy hand",
  },
  {
    key: "wobble",
    label: "Hand drift",
    min: 0,
    max: 1.8,
    step: 0.05,
    left: "Steady",
    right: "Loose",
  },
  {
    key: "grain",
    label: "Paper tooth",
    min: 0,
    max: 1.4,
    step: 0.05,
    left: "Smooth",
    right: "Dry & broken",
  },
  {
    key: "textureScale",
    label: "Texture size",
    min: 0.5,
    max: 6,
    step: 0.1,
    left: "Fine tooth",
    right: "Coarse tooth",
  },
];

function toast(message) {
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").hidden = true), 4000);
}

function download(blob, name) {
  const a = document.createElement("a"),
    url = URL.createObjectURL(blob);

  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const filename = () =>
  `inkfield-${state.scene}-${state.settings.seed.replaceAll(/[^a-z0-9_-]/gi, "-").slice(0, 50) || "edition"}`;

function settings() {
  return {
    ...state.settings,
    accent: state.accent ? DEFAULTS.accent : state.settings.ink,
  };
}

function buildScene() {
  return state.scene === "freehand"
    ? { width: 900, height: 980, marks: state.freehand }
    : makeScene(state.scene, settings(), state.text);
}

function persist() {
  try {
    localStorage.setItem("inkfield-v1", JSON.stringify(recipe()));
  } catch {
    /* Drawing remains usable if local storage is unavailable. */
  }
}

function draw() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    try {
      currentScene = buildScene();
      lastStats = render(artwork, currentScene, { ...settings(), scale: 1.5 });
      $(".sheet-caption > span:last-child").textContent =
        `${currentScene.width} × ${currentScene.height}`;
      $("#render-status").textContent =
        `${lastStats.marks} gestures · ${Math.round(lastStats.ms)} ms`;
      $("#seed-caption").textContent = `SEED / ${state.settings.seed}`;
      $("#undo").disabled = !state.freehand.length;
      $("#clear").disabled = !state.freehand.length;
      artwork.setAttribute(
        "aria-label",
        `${SCENES[state.scene].label}, drawn with ${BRUSHES[state.settings.tool].name}. Seed ${state.settings.seed}.`,
      );
      persist();
    } catch (error) {
      console.error(error);
      toast(error.message);
    }
  });
}

function sync() {
  document
    .querySelectorAll("[data-tool]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.tool === state.settings.tool),
    );
  document.querySelectorAll("[data-scene]").forEach((b) => {
    b.setAttribute("aria-selected", b.dataset.scene === state.scene);
    b.tabIndex = b.dataset.scene === state.scene ? 0 : -1;
  });
  document
    .querySelectorAll("[data-paper]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.paper === state.settings.paper),
    );

  for (const control of controls) {
    const input = $(`#${control.key}`);
    input.value = state.settings[control.key];
    input.style.setProperty(
      "--value",
      `${((input.value - control.min) / (control.max - control.min)) * 100}%`,
    );
    $(`#${control.key}-output`).textContent = Number(input.value).toFixed(2);
  }

  $("#tool-note").textContent =
    state.scene === "marks"
      ? "All four tools are shown together. The hand and paper controls apply to every sample."
      : BRUSHES[state.settings.tool].note;
  $("#seed").value = state.settings.seed;
  $("#accent-toggle").checked = state.accent;
  $(".accent-switch").hidden =
    state.scene === "reaper" ||
    state.scene.startsWith("sink") ||
    state.scene.startsWith("cloud") ||
    state.scene.startsWith("agent");
  $("#lettering-text").value = state.text;
  $("#lettering-control").hidden = state.scene !== "lettering";
  $("#freehand-actions").hidden = state.scene !== "freehand";
  $("#canvas-wrap").classList.toggle("drawing", state.scene === "freehand");
  $("#sheet-name").textContent =
    {
      reaper: "06 — THE REAPER / ONE INK",
      sink: "07 — EVERY FEATURE / YOU NEED",
      flash: "01 — ODD COMPANY",
      lettering: "02 — WORDS WITH CHARACTER",
      marks: "03 — THE TOOL ROLL",
      creature: "04 — NIGHT SHIFT",
      freehand: "05 — YOUR HAND, YOUR MARKS",
    }[state.scene] ??
    `${state.scene.startsWith("agent") ? "AGENT" : state.scene.startsWith("cloud") ? "CLOUD" : "SINK"} STUDY / ${SCENES[state.scene].note.toUpperCase()}`;
}

function changeScene(name) {
  state.scene = name;

  if (SCENES[name].settings) {
    state.settings = { ...SCENES[name].settings };
    state.accent = false;
  }

  sync();
  draw();
}

for (const [key, scene] of Object.entries(SCENES)) {
  const button = document.createElement("button");
  button.className = "tab";
  button.dataset.scene = key;
  button.textContent = scene.label;
  button.setAttribute("role", "tab");
  button.setAttribute("aria-controls", "paper-space");
  button.title = scene.note;
  button.addEventListener("click", () => changeScene(key));
  $("#scene-tabs").append(button);
}

$("#scene-tabs").addEventListener("keydown", (event) => {
  const keys = Object.keys(SCENES),
    index = keys.indexOf(state.scene);

  const next =
    event.key === "ArrowRight"
      ? keys[(index + 1) % keys.length]
      : event.key === "ArrowLeft"
        ? keys[(index + keys.length - 1) % keys.length]
        : event.key === "Home"
          ? keys[0]
          : event.key === "End"
            ? keys.at(-1)
            : null;

  if (next) {
    event.preventDefault();
    changeScene(next);
    $(`[data-scene="${next}"]`).focus();
  }
});

for (const [i, [key, brush]] of Object.entries(BRUSHES).entries()) {
  const button = document.createElement("button");
  button.className = "tool";
  button.dataset.tool = key;
  button.title = brush.note;
  button.innerHTML = `<span class="tool-number">0${i + 1}</span><canvas aria-hidden="true"></canvas><span class="tool-name">${brush.name}</span>`;
  button.setAttribute("aria-label", brush.name);
  button.addEventListener("click", () => {
    state.settings.tool = key;
    sync();
    draw();
  });
  $("#tools").append(button);

  const points = curve([
    [7, 24],
    [24, 14],
    [42, 19],
    [60, 9],
    [78, 14],
    [91, 7],
  ]);

  render(
    button.querySelector("canvas"),
    {
      width: 100,
      height: 36,
      marks: [{ kind: "stroke", id: "swatch", points, tool: key }],
    },
    { ...DEFAULTS, grain: 0.9, paper: "transparent", scale: 2 },
  );
}

for (const c of controls) {
  const div = document.createElement("div");
  div.className = "slider-block";
  div.innerHTML = `<div class="slider-label"><label for="${c.key}">${c.label}</label><output for="${c.key}" id="${c.key}-output"></output></div><input type="range" id="${c.key}" min="${c.min}" max="${c.max}" step="${c.step}" /><div class="slider-endpoints"><span>${c.left}</span><span>${c.right}</span></div>`;
  $("#sliders").append(div);
  div.querySelector("input").addEventListener("input", (event) => {
    state.settings[c.key] = Number(event.target.value);
    sync();
    draw();
  });
}

for (const paper of ["ivory", "white", "grey"]) {
  const button = document.createElement("button");
  button.className = "paper-option";
  button.dataset.paper = paper;
  button.textContent = paper[0].toUpperCase() + paper.slice(1);
  button.addEventListener("click", () => {
    state.settings.paper = paper;
    sync();
    draw();
  });
  $("#paper-options").append(button);
}

$("#accent-toggle").addEventListener("change", (event) => {
  state.accent = event.target.checked;
  draw();
});

$("#reset").addEventListener("click", () => {
  const defaults =
    SCENES[state.scene].settings ??
    (state.scene === "sink" ? SINK_SETTINGS : DEFAULTS);

  for (const c of controls) {state.settings[c.key] = defaults[c.key];}

  sync();
  draw();
  toast("Hand settings reset.");
});

$("#seed").addEventListener("change", (event) => {
  state.settings.seed = event.target.value.trim() || DEFAULTS.seed;
  sync();
  draw();
});

$("#new-seed").addEventListener("click", () => {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  state.settings.seed = `FIELD-${value[0].toString(36).toUpperCase().slice(0, 6)}`;
  sync();
  draw();
});

$("#lettering-text").addEventListener("input", (event) => {
  state.text = event.target.value;
  draw();
});

function recipe() {
  return {
    format: "inkfield-recipe",
    version: 1,
    engine: "0.1.0",
    settings: { ...state.settings },
    scene: state.scene,
    text: state.text,
    accent: state.accent,
    freehand: state.freehand,
  };
}

function loadRecipe(data) {
  if (
    data.format !== "inkfield-recipe" ||
    data.version !== 1 ||
    data.engine !== "0.1.0"
  )
    {throw new Error("This file is not a compatible Inkfield v0.1 recipe.");}

  if (
    !SCENES[data.scene] ||
    typeof data.text !== "string" ||
    data.text.length > 160 ||
    typeof data.accent !== "boolean" ||
    !Array.isArray(data.freehand) ||
    data.freehand.length > 3000
  )
    {throw new Error("Invalid recipe content.");}

  const nextSettings = resolveSettings(data.settings);
  let points = 0;
  const ids = new Set();

  for (const op of data.freehand) {
    points += op.points?.length || 0;

    if (
      op.kind !== "stroke" ||
      typeof op.id !== "string" ||
      ids.has(op.id) ||
      !BRUSHES[op.tool] ||
      !Number.isFinite(op.width) ||
      op.width <= 0 ||
      op.width > 100 ||
      !Array.isArray(op.points) ||
      !op.points.length ||
      op.points.some(
        (p) =>
          !Array.isArray(p) ||
          p.length < 2 ||
          p.length > 3 ||
          !p.every(Number.isFinite) ||
          Math.abs(p[0]) > 5000 ||
          Math.abs(p[1]) > 5000 ||
          (p[2] !== undefined && (p[2] < 0 || p[2] > 4)),
      )
    )
      {throw new Error("Invalid freehand stroke in recipe.");}

    ids.add(op.id);
  }

  if (points > 200_000) {throw new Error("This recipe contains too many points.");}

  Object.assign(state, {
    settings: nextSettings,
    scene: data.scene,
    text: data.text,
    accent: data.accent,
    freehand: data.freehand,
  });
  strokeNumber = state.freehand.length;
}

$("#save-preset").addEventListener("click", () => {
  download(
    new Blob([JSON.stringify(recipe(), null, 2)], { type: "application/json" }),
    filename() + ".json",
  );
  toast("Recipe saved with seed, settings, and strokes.");
});

$("#load-preset").addEventListener("click", () => $("#preset-file").click());

$("#preset-file").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];

  if (!file) {return;}

  try {
    if (file.size > 12_000_000)
      {throw new Error("Recipe must be smaller than 12 MB.");}

    loadRecipe(JSON.parse(await file.text()));
    sync();
    draw();
    toast("Recipe restored.");
  } catch (error) {
    toast(error.message);
  }

  event.target.value = "";
});

$("#export-png").addEventListener("click", async () => {
  const button = $("#export-png");
  button.disabled = true;
  button.textContent = "Making your print…";

  try {
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );
    const output = document.createElement("canvas");
    render(output, buildScene(), {
      ...settings(),
      paper: $("#transparent").checked ? "transparent" : state.settings.paper,
      scale: Number($("#export-scale").value),
    });

    const blob = await new Promise((resolve) =>
      output.toBlob(resolve, "image/png"),
    );

    if (!blob) {throw new Error("PNG export failed.");}

    download(blob, filename() + ".png");
    toast(`Exported ${output.width} × ${output.height} PNG.`);
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
    button.innerHTML = "Export drawing <span>↓</span>";
  }
});

const references = [
  ["flash", "04 / Dry contour & black masses"],
  ["cartoon", "03 / Bold, uneven cartoon line"],
  ["marks", "01 / Gestures & scribbles"],
  ["hatching", "02 / Contour hatching & contrast"],
];

for (const [file, caption] of references) {
  const figure = document.createElement("figure");
  const img = document.createElement("img");
  img.src = `/public/references/${file}.jpg`;
  img.alt = caption;
  img.loading = "lazy";
  const label = document.createElement("figcaption");
  label.textContent = caption;
  figure.append(img, label);
  $("#reference-images").append(figure);
}

function toggleReference(show) {
  $("#reference-tray").hidden = !show;
  $("#toggle-reference").setAttribute("aria-pressed", show);
}

$("#toggle-reference").addEventListener("click", () =>
  toggleReference($("#reference-tray").hidden),
);

$("#close-reference").addEventListener("click", () => toggleReference(false));

$("#open-guide").addEventListener("click", () => $("#guide").showModal());

$("#close-guide").addEventListener("click", () => $("#guide").close());

$("#toggle-zoom").addEventListener("click", () => {
  $("#zoom-image").src = artwork.toDataURL();
  $("#zoom-dialog").showModal();
  $("#toggle-zoom").setAttribute("aria-pressed", true);
});

$("#close-zoom").addEventListener("click", () => $("#zoom-dialog").close());

$("#zoom-dialog").addEventListener("close", () =>
  $("#toggle-zoom").setAttribute("aria-pressed", false),
);

let activeStroke = null,
  activePointer = null;

function point(event) {
  const rect = artwork.getBoundingClientRect();

  return [
    ((event.clientX - rect.left) / rect.width) * 900,
    ((event.clientY - rect.top) / rect.height) * 980,
    event.pointerType === "pen" ? Math.max(0.08, event.pressure * 1.6) : 1,
  ];
}

function livePreview() {
  const ctx = live.getContext("2d");
  ctx.clearRect(0, 0, live.width, live.height);

  if (!activeStroke) {return;}

  ctx.strokeStyle = state.settings.ink;
  ctx.fillStyle = state.settings.ink;
  ctx.lineWidth =
    activeStroke.width * state.settings.width * state.settings.pressure;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  activeStroke.points.forEach((p, i) =>
    i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]),
  );
  ctx.stroke();
}

artwork.addEventListener("pointerdown", (event) => {
  if (
    state.scene !== "freehand" ||
    event.button !== 0 ||
    activePointer !== null
  )
    {return;}

  event.preventDefault();
  activePointer = event.pointerId;
  artwork.setPointerCapture(event.pointerId);
  let id;

  do {
    id = `freehand/${strokeNumber++}`;
  } while (state.freehand.some((s) => s.id === id));

  activeStroke = {
    kind: "stroke",
    id,
    points: [point(event)],
    tool: state.settings.tool,
    width: BRUSHES[state.settings.tool].width,
  };
  livePreview();
});

artwork.addEventListener("pointermove", (event) => {
  if (event.pointerId !== activePointer || !activeStroke) {return;}

  const coalesced = event.getCoalescedEvents?.();
  const events = coalesced?.length ? coalesced : [event];

  for (const e of events) {
    const p = point(e),
      prev = activeStroke.points.at(-1);

    if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.8)
      {activeStroke.points.push(p);}
  }

  livePreview();
});

function finishStroke(event) {
  if (event.pointerId !== activePointer || !activeStroke) {return;}

  state.freehand.push(activeStroke);
  activeStroke = null;
  activePointer = null;
  live.getContext("2d").clearRect(0, 0, 900, 980);
  draw();
}

artwork.addEventListener("pointerup", finishStroke);

artwork.addEventListener("lostpointercapture", finishStroke);

artwork.addEventListener("pointercancel", (event) => {
  if (event.pointerId !== activePointer) {return;}

  activeStroke = null;
  activePointer = null;
  live.getContext("2d").clearRect(0, 0, 900, 980);
});

$("#undo").addEventListener("click", () => {
  state.freehand.pop();
  draw();
});

$("#clear").addEventListener("click", () => {
  state.freehand = [];
  draw();
});

document.addEventListener("keydown", (event) => {
  if (
    state.scene === "freehand" &&
    (event.metaKey || event.ctrlKey) &&
    event.key === "z" &&
    !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)
  ) {
    event.preventDefault();
    state.freehand.pop();
    draw();
  }
});

try {
  const saved = localStorage.getItem("inkfield-v1");

  if (saved) {loadRecipe(JSON.parse(saved));}
} catch {
  /* Old or invalid storage starts a fresh sheet. */
}

const requestedScene = new URLSearchParams(location.search).get("scene");

if (SCENES[requestedScene]) {
  if (
    (SCENES[requestedScene].settings ||
      ["reaper", "sink"].includes(requestedScene)) &&
    state.scene !== requestedScene
  ) {
    state.settings = {
      ...(SCENES[requestedScene].settings ??
        (requestedScene === "sink" ? SINK_SETTINGS : REAPER_SETTINGS)),
    };
    state.accent = false;
  }

  state.scene = requestedScene;
}

sync();

draw();

// A deliberately small, read-only hook for browser regression checks.
window.inkfield = {
  getState: () => structuredClone(recipe()),
  getScene: () => structuredClone(currentScene),
  getStats: () => ({ ...lastStats }),
};
