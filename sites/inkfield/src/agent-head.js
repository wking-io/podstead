import { createHeadRenderer } from "./engine/head-renderer.js";
import { HEAD_REST, HEAD_LIMITS } from "./art/agent-head.js";
import { EYE_STYLES, DEFAULT_EYES } from "./art/agent-eyes.js";
import { createEyeMotion, RESTING_EYES } from "./engine/eye-motion.js";

const THEMES = [
  ["original", "Original pink", "#FF4ECF", "#A60079"],
  ["paper", "Black on paper", "#F9F3E5", "#161616"],
  ["cobalt-club", "Cobalt Club", "#2342F5", "#061986"],
  ["festival", "Festival", "#FF6B45", "#A22100"],
  ["electric-plum", "Electric Plum", "#312061", "#181030"],
  ["after-hours", "After Hours", "#151A33", "#0A0D19"],
  ["jungle-rave", "Jungle Rave", "#006847", "#003423"],
  ["purple-haze", "Purple Haze", "#4F2575", "#27123A"],
  ["azure-cream", "Azure Cream", "#215AD2", "#102D69"],
  ["violet-fizz", "Violet Fizz", "#6B36D8", "#341671"],
  ["cream-heat", "Cream Heat", "#F05B24", "#812909"],
  ["turquoise-fizz", "Turquoise Fizz", "#E7A81F", "#76550D"],
];

const POSES = [
  ["Up left", -48, 34],
  ["Up", 0, 34],
  ["Up right", 48, 34],
  ["Left", -48, 0],
  ["Front", 0, 0],
  ["Right", 48, 0],
  ["Down left", -48, -34],
  ["Down", 0, -34],
  ["Down right", 48, -34],
];

const $ = (selector) => document.querySelector(selector);

const canvas = $("#head");

const stage = $("#stage");

const reduced = matchMedia("(prefers-reduced-motion: reduce)");

const requestedEyes = new URLSearchParams(location.search).get("eyes");

const state = {
  ...HEAD_REST,
  target: { ...HEAD_REST },
  following: !reduced.matches,
  range: 55,
  lag: 110,
  grain: 1.15,
  theme: "original",
  eyeMotion: !reduced.matches,
  eyePose: { ...RESTING_EYES },
  eyes: EYE_STYLES.some((style) => style.id === requestedEyes)
    ? requestedEyes
    : DEFAULT_EYES,
};

const renderer = createHeadRenderer(canvas, {
  grain: state.grain,
  ink: THEMES[0][3],
  eyes: state.eyes,
});

let frame = 0,
  previousTime = 0,
  lastDraw = {},
  pointer = null;

let poseRenderer, poseCanvas;

let eyeTimer = 0,
  nextEyeAt = null;

const eyeMotion = createEyeMotion({ start: performance.now() });

const eyesEnabled = () =>
  state.eyeMotion && state.eyes === "joined" && !document.hidden;

function requestFrame() {
  if (!frame && !document.hidden) {frame = requestAnimationFrame(step);}
}

function syncEyeMotion() {
  clearTimeout(eyeTimer);
  eyeTimer = 0;
  nextEyeAt = null;
  eyeMotion.reset(performance.now());
  state.eyePose = { ...RESTING_EYES };
  const supported = state.eyes === "joined";
  $("#eye-motion").disabled = !supported;
  $("#eye-motion").textContent = supported
    ? state.eyeMotion
      ? "Pause eyes"
      : "Animate eyes"
    : "Eye motion: joined only";
  $("#eye-motion").setAttribute(
    "aria-pressed",
    String(supported && state.eyeMotion),
  );

  if (eyesEnabled()) {requestFrame();}
}

function draw() {
  renderer.render(state.yaw, state.pitch, state.eyePose);
  canvas.dataset.yaw = state.yaw.toFixed(2);
  canvas.dataset.pitch = state.pitch.toFixed(2);
  lastDraw = { yaw: state.yaw, pitch: state.pitch, ...state.eyePose };
}

function step(time) {
  frame = 0;
  clearTimeout(eyeTimer);
  eyeTimer = 0;
  const dt = previousTime ? Math.min(50, time - previousTime) : 16.7;
  previousTime = time;
  const alpha = reduced.matches ? 1 : 1 - Math.exp(-dt / state.lag);
  state.yaw += (state.target.yaw - state.yaw) * alpha;
  state.pitch += (state.target.pitch - state.pitch) * alpha;

  const headMoving = !(
    Math.abs(state.target.yaw - state.yaw) < 0.025 &&
    Math.abs(state.target.pitch - state.pitch) < 0.025
  );

  if (!headMoving) {
    state.yaw = state.target.yaw;
    state.pitch = state.target.pitch;
    previousTime = 0;
  }

  const eyes = eyesEnabled()
    ? eyeMotion.sample(performance.now())
    : { pose: RESTING_EYES, active: false, nextAt: Infinity };

  state.eyePose = { ...eyes.pose };
  nextEyeAt = Number.isFinite(eyes.nextAt) ? eyes.nextAt : null;

  if (
    Math.abs(state.yaw - lastDraw.yaw) > 0.008 ||
    Math.abs(state.pitch - lastDraw.pitch) > 0.008 ||
    ["blink", "gazeX", "gazeY"].some(
      (key) => Math.abs(state.eyePose[key] - lastDraw[key]) > 0.0001,
    )
  )
    {draw();}

  if (headMoving || eyes.active) {requestFrame();}
  else if (nextEyeAt !== null) {
    eyeTimer = setTimeout(
      () => {
        eyeTimer = 0;
        requestFrame();
      },
      Math.max(0, nextEyeAt - performance.now()),
    );
  }
}

function look(yaw, pitch) {
  state.target = {
    yaw: Math.max(-HEAD_LIMITS.yaw, Math.min(HEAD_LIMITS.yaw, yaw)),
    pitch: Math.max(-HEAD_LIMITS.pitch, Math.min(HEAD_LIMITS.pitch, pitch)),
  };
  requestFrame();
}

function followUI() {
  $("#follow").textContent = state.following
    ? "Pause tracking"
    : "Follow pointer";
  $("#follow").setAttribute("aria-pressed", String(state.following));
  $("#head-help").textContent = state.following
    ? "Move your pointer. The head looks your way."
    : "Holding this angle. Use the arrow keys to turn.";
}

function pointAt(event) {
  if (
    !state.following ||
    (event.pointerType === "touch" && !stage.contains(event.target))
  )
    {return;}

  const bounds = stage.getBoundingClientRect();

  const cx = bounds.left + bounds.width / 2,
    cy = bounds.top + bounds.height / 2;

  const dx = event.clientX - cx,
    dy = event.clientY - cy;

  const x = Math.max(
    -1,
    Math.min(
      1,
      dx /
        Math.max(
          bounds.width * 0.47,
          dx < 0 ? cx * 0.82 : (innerWidth - cx) * 0.82,
        ),
    ),
  );

  const y = Math.max(
    -1,
    Math.min(
      1,
      -dy /
        Math.max(
          bounds.height * 0.47,
          dy < 0 ? cy * 0.82 : (innerHeight - cy) * 0.82,
        ),
    ),
  );

  pointer = {
    clientX: event.clientX,
    clientY: event.clientY,
    pointerType: event.pointerType,
    target: event.target,
  };
  look(x * state.range, y * state.range * 0.68);
}

document.addEventListener("pointermove", pointAt, { passive: true });

stage.addEventListener("pointerdown", (event) => {
  if (event.pointerType !== "mouse") {
    state.following = true;
    followUI();
    stage.setPointerCapture(event.pointerId);
    pointAt(event);
  }
});

function release() {
  pointer = null;

  if (state.following) {look(HEAD_REST.yaw, HEAD_REST.pitch);}
}

document.documentElement.addEventListener("pointerleave", release);

stage.addEventListener("pointerup", (event) => {
  if (event.pointerType !== "mouse") {release();}
});

stage.addEventListener("pointercancel", release);

window.addEventListener("blur", release);

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    cancelAnimationFrame(frame);
    frame = 0;
    previousTime = 0;
    clearTimeout(eyeTimer);
    eyeTimer = 0;
    nextEyeAt = null;
  } else {
    syncEyeMotion();
    draw();

    if (state.following) {look(HEAD_REST.yaw, HEAD_REST.pitch);}
    else {requestFrame();}
  }
});

window.addEventListener("resize", () => {
  if (pointer) {pointAt(pointer);}
});

stage.addEventListener("keydown", (event) => {
  const keys = {
    ArrowLeft: [-8, 0],
    ArrowRight: [8, 0],
    ArrowUp: [0, 7],
    ArrowDown: [0, -7],
  };

  if (!keys[event.key] && event.key !== "Home") {return;}

  event.preventDefault();
  state.following = false;
  followUI();
  const delta = keys[event.key];
  look(
    delta ? state.target.yaw + delta[0] : 0,
    delta ? state.target.pitch + delta[1] : 0,
  );
});

$("#follow").addEventListener("click", () => {
  state.following = !state.following;

  if (!state.following) {look(state.yaw, state.pitch);}
  else if (pointer) {pointAt(pointer);}

  followUI();
});

$("#center").addEventListener("click", () => {
  state.following = false;
  followUI();
  look(0, 0);
});

reduced.addEventListener("change", () => {
  if (reduced.matches) {
    state.following = false;
    state.eyeMotion = false;
    syncEyeMotion();
    followUI();
    look(HEAD_REST.yaw, HEAD_REST.pitch);
  }
});

$("#eye-motion").addEventListener("click", () => {
  state.eyeMotion = !state.eyeMotion;
  syncEyeMotion();
  draw();
});

function renderPoses() {
  if (!poseRenderer) {
    poseCanvas = document.createElement("canvas");
    poseRenderer = createHeadRenderer(poseCanvas, {
      resolution: 400,
      grain: state.grain,
    });
  }

  poseRenderer.setInk(THEMES.find((theme) => theme[0] === state.theme)[3]);
  poseRenderer.setEyes(state.eyes);

  for (const [i, pose] of POSES.entries()) {
    poseRenderer.render(pose[1], pose[2]);
    const preview = document.querySelectorAll(".pose canvas")[i];
    preview.width = 400;
    preview.height = 400;
    preview.getContext("2d").drawImage(poseCanvas, 0, 0);
  }
}

$(".pose-grid").innerHTML = POSES.map(
  ([name], index) =>
    `<button class="pose" type="button" data-pose="${index}" aria-pressed="false"><canvas aria-hidden="true"></canvas><span>${name}</span></button>`,
).join("");

for (const button of document.querySelectorAll(".pose"))
  {button.addEventListener("click", () => {
    state.following = false;
    followUI();
    const pose = POSES[Number(button.dataset.pose)];
    look(pose[1], pose[2]);

    for (const option of document.querySelectorAll(".pose"))
      {option.setAttribute("aria-pressed", String(option === button));}
  });}

$("#angles").addEventListener("click", () => {
  const sheet = $("#pose-sheet");
  sheet.hidden = !sheet.hidden;
  $("#angles").setAttribute("aria-expanded", String(!sheet.hidden));
  $("#angles").textContent = sheet.hidden ? "Show angles" : "Hide angles";

  if (!sheet.hidden) {renderPoses();}
});

$("#theme").innerHTML = THEMES.map(
  ([id, name]) => `<option value="${id}">${name}</option>`,
).join("");

$("#eyes").innerHTML = [
  ["Focused studies", EYE_STYLES.filter((style) => style.family === "focused")],
  ["Other eyes", EYE_STYLES.filter((style) => style.family !== "focused")],
]
  .map(
    ([label, styles]) =>
      `<optgroup label="${label}">${styles
        .map(
          (style) =>
            `<option value="${style.id}">${style.number} · ${style.name}</option>`,
        )
        .join("")}</optgroup>`,
  )
  .join("");

$("#eyes").value = state.eyes;

$("#eyes").addEventListener("change", (event) => {
  state.eyes = event.target.value;
  renderer.setEyes(state.eyes);
  syncEyeMotion();
  const style = EYE_STYLES.find((item) => item.id === state.eyes);
  canvas.setAttribute(
    "aria-label",
    `A hand-drawn CRT robot head with ${style.name.toLowerCase()} eyes`,
  );
  draw();

  if (!$("#pose-sheet").hidden) {renderPoses();}
});

$("#theme").addEventListener("change", (event) => {
  const theme = THEMES.find((item) => item[0] === event.target.value);
  state.theme = theme[0];
  document.body.style.setProperty("--paper", theme[2]);
  document.body.style.setProperty("--ink", theme[3]);
  const channels = [1, 3, 5].map((i) => Number.parseInt(theme[2].slice(i, i + 2), 16));

  const brightness =
    channels[0] * 0.299 + channels[1] * 0.587 + channels[2] * 0.114;

  document.body.style.setProperty(
    "--text",
    brightness < 110 ? "#f9f3e5" : "#242120",
  );
  renderer.setInk(theme[3]);
  draw();

  if (!$("#pose-sheet").hidden) {renderPoses();}
});

$("#turn").addEventListener("input", (event) => {
  state.range = Number(event.target.value);
  $("#turn-value").textContent = `${state.range}°`;

  if (pointer) {pointAt(pointer);}
});

$("#lag").addEventListener("input", (event) => {
  state.lag = Number(event.target.value);
  $("#lag-value").textContent = `${state.lag} ms`;
});

$("#grain").addEventListener("input", (event) => {
  state.grain = Number(event.target.value);
  $("#grain-value").textContent = state.grain.toFixed(2);
  renderer.setGrain(state.grain);
  draw();

  if (poseRenderer) {poseRenderer.setGrain(state.grain);}

  if (!$("#pose-sheet").hidden) {renderPoses();}
});

$("#save").addEventListener("click", () => {
  const pose = {
    yaw: state.yaw,
    pitch: state.pitch,
    eyes: { ...state.eyePose },
  };

  const exportCanvas = document.createElement("canvas");
  const ink = THEMES.find((theme) => theme[0] === state.theme)[3];

  const exportRenderer = createHeadRenderer(exportCanvas, {
    resolution: 1920,
    grain: state.grain,
    ink,
    eyes: state.eyes,
  });

  exportRenderer.render(pose.yaw, pose.pitch, pose.eyes);
  const anchor = document.createElement("a");
  anchor.download = `agent-head-${state.eyes}-${state.theme}.png`;
  anchor.href = exportCanvas.toDataURL();
  anchor.click();
  $("#announcement").textContent = "Transparent head PNG saved.";
});

followUI();

syncEyeMotion();

draw();

window.agentHead = {
  getState: () => ({
    ...state,
    target: { ...state.target },
    eyePose: { ...state.eyePose },
    running: Boolean(frame),
    eyeTimerPending: Boolean(eyeTimer),
    nextEyeAt,
    reducedMotion: reduced.matches,
  }),
  hold(yaw, pitch) {
    state.following = false;
    followUI();
    look(yaw, pitch);
  },
};
