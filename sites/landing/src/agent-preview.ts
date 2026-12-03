import { createLandingAgent, createEyeMotion, RESTING_EYES } from "@podstead/inkfield";
import type { Settings } from "@podstead/inkfield";
import type { SketchRecipe } from "./sketch-settings";
import { defaultBoil } from "./sketch-settings";

type AgentRenderer = ReturnType<typeof createLandingAgent>;

type DrawingState =
  | { status: "empty" }
  | { status: "pending"; key: string; settings: Settings; amount: number }
  | { status: "ready"; key: string; renderer: AgentRenderer };

export const restingHead = { yaw: 24, pitch: -12 };

export function createAgentPreview(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!context) {
    throw new Error("Agent drawing context is unavailable.");
  }

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const eyes = createEyeMotion({ start: performance.now() });
  const pose = { ...restingHead };
  let target = { ...restingHead };
  let drawing: DrawingState = { status: "empty" };
  let lifecycle: "visible" | "hidden" = "visible";
  let boil = defaultBoil();
  let ink = "#A60079";
  let frameRequest = 0;
  let timer = 0;
  let previousTime = 0;
  let rendered = 0;
  let lastKey = "";
  const stillFrames = new Map<number, HTMLCanvasElement>();
  let stillPose = "";

  function stop() {
    cancelAnimationFrame(frameRequest);
    clearTimeout(timer);
    frameRequest = 0;
    timer = 0;
    previousTime = 0;
  }

  function requestDraw() {
    clearTimeout(timer);
    timer = 0;

    if (!frameRequest && lifecycle === "visible" && !document.hidden) {
      frameRequest = requestAnimationFrame(step);
    }
  }

  function renderPose(
    renderer: AgentRenderer,
    eyePose: typeof RESTING_EYES,
    frame: number,
    moving: boolean,
  ) {
    const poseKey = JSON.stringify([pose.yaw, pose.pitch, eyePose, ink]);
    const key = `${poseKey}/${frame}`;

    if (key === lastKey) {
      return;
    }

    if (poseKey !== stillPose) {
      stillFrames.clear();
      stillPose = poseKey;
    }

    const cached = stillFrames.get(frame);

    if (cached) {
      context?.clearRect(0, 0, canvas.width, canvas.height);
      context?.drawImage(cached, 0, 0);
    } else {
      const start = performance.now();
      renderer.render(pose.yaw, pose.pitch, eyePose, frame);
      canvas.dataset.lastFrameMs = String(performance.now() - start);
      canvas.dataset.renderedFrames = String(++rendered);

      if (!moving) {
        const snapshot = document.createElement("canvas");
        snapshot.width = canvas.width;
        snapshot.height = canvas.height;
        snapshot.getContext("2d", { willReadFrequently: true })?.drawImage(canvas, 0, 0);
        stillFrames.set(frame, snapshot);
      }
    }

    lastKey = key;
    canvas.dataset.boilFrame = String(frame);
    canvas.dataset.boilFrames = String(renderer.cachedTextFrames);
    canvas.dataset.yaw = pose.yaw.toFixed(2);
    canvas.dataset.pitch = pose.pitch.toFixed(2);
    canvas.dataset.blink = eyePose.blink.toFixed(3);
  }

  function prepare() {
    if (drawing.status !== "pending") {
      return;
    }

    const { settings, amount, key } = drawing;

    const renderer = createLandingAgent(canvas, settings, {
      boilAmount: amount,
      ink,
    });

    drawing = { status: "ready", key, renderer };
    stillFrames.clear();
    lastKey = "";
    canvas.dataset.seed = settings.seed;
    canvas.dataset.ready = "true";
  }

  function advancePose(time: number, motion: boolean) {
    const dt = previousTime ? Math.min(50, time - previousTime) : 16.7;
    previousTime = time;
    const alpha = 1 - Math.exp(-dt / 110);
    pose.yaw += (target.yaw - pose.yaw) * alpha;
    pose.pitch += (target.pitch - pose.pitch) * alpha;

    const moving =
      motion &&
      (Math.abs(target.yaw - pose.yaw) > 0.03 || Math.abs(target.pitch - pose.pitch) > 0.03);

    if (!moving) {
      Object.assign(pose, motion ? target : restingHead);
    }

    return moving;
  }

  function scheduleNext(time: number, active: boolean, boiling: boolean, nextEye: number) {
    if (active) {
      requestDraw();

      return;
    }

    const interval = 1000 / boil.fps;

    const next = Math.min(
      boiling ? (Math.floor(time / interval) + 1) * interval : Infinity,
      nextEye,
    );

    if (Number.isFinite(next)) {
      timer = window.setTimeout(requestDraw, Math.max(1, next - time));
    }
  }

  function step(time: number) {
    frameRequest = 0;
    prepare();

    if (drawing.status !== "ready") {
      return;
    }

    const motion = !reduced.matches;
    const moving = advancePose(time, motion);

    const eye = motion
      ? eyes.sample(performance.now())
      : { pose: RESTING_EYES, active: false, nextAt: Infinity };

    const boiling = motion && boil.enabled && boil.amount > 0;
    const interval = 1000 / boil.fps;
    const frame = boiling ? Math.floor(time / interval) % 3 : 0;
    renderPose(drawing.renderer, eye.pose, frame, moving || eye.active);
    canvas.dataset.boilState = reduced.matches ? "reduced-motion" : boiling ? "playing" : "off";

    if (!motion) {
      return;
    }

    scheduleNext(time, moving || eye.active, boiling, eye.nextAt);
  }

  function update(settings: Settings, nextBoil: SketchRecipe["boil"]) {
    const key = JSON.stringify([
      { ...settings, ink: "#000000", paper: "transparent" },
      nextBoil.amount,
    ]);

    boil = nextBoil;

    if (drawing.status === "empty" || drawing.key !== key) {
      drawing = {
        status: "pending",
        key,
        settings: { ...settings },
        amount: boil.amount,
      };
    }

    requestDraw();
  }

  function setInk(value: string) {
    if (value === ink) {
      return;
    }

    ink = value;

    if (drawing.status === "ready") {
      drawing.renderer.setInk(ink);
    }

    requestDraw();
  }

  function resetMotion() {
    stop();
    target = { ...restingHead };
    eyes.reset(performance.now());

    if (lifecycle === "hidden" || document.hidden) {
      canvas.dataset.boilState = "hidden";

      return;
    }

    requestDraw();
  }

  document.addEventListener(
    "pointermove",
    (event) => {
      if (
        event.pointerType === "touch" ||
        reduced.matches ||
        document.hidden ||
        lifecycle === "hidden"
      ) {
        return;
      }

      const box = canvas.getBoundingClientRect();

      const cx = box.left + box.width * 0.57,
        cy = box.top + box.height * 0.55;

      const x = (event.clientX - cx) / Math.max(box.width, innerWidth * 0.65);
      const y = (event.clientY - cy) / Math.max(box.height, innerHeight * 0.65);
      target = {
        yaw: Math.max(-38, Math.min(55, 24 + x * 42)),
        pitch: Math.max(-35, Math.min(30, -12 - y * 34)),
      };
      requestDraw();
    },
    { passive: true },
  );
  document.documentElement.addEventListener("pointerleave", resetMotion);
  window.addEventListener("blur", resetMotion);
  reduced.addEventListener("change", resetMotion);
  document.addEventListener("visibilitychange", resetMotion);
  window.addEventListener("pagehide", () => {
    lifecycle = "hidden";
    resetMotion();
  });
  window.addEventListener("pageshow", () => {
    lifecycle = "visible";
    resetMotion();
  });

  return { update, setInk };
}
