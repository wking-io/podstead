import { renderReaperSlash } from "@podstead/inkfield";
import type { Settings } from "@podstead/inkfield";
import type { SketchRecipe } from "./sketch-settings";

type Frames = {
  key: string;
  settings: Settings;
  amount: number;
  masks: Array<string>;
  prepared?: ReadonlyArray<string>;
};

type SlashState =
  | { status: "empty" }
  | (Frames & { status: "loading" | "building"; intent: "rest" | "slash" })
  | (Frames & { status: "ready" })
  | (Frames & { status: "playing"; animation: Animation });

export function createReaperSlash(artwork: HTMLElement, trigger: HTMLButtonElement) {
  const canvas = document.createElement("canvas");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let state: SlashState = { status: "empty" };
  let lifecycle: "visible" | "hidden" = "visible";
  let pendingFrame = 0;
  let renders = 0;
  let plays = 0;

  function allowed() {
    return !reduced.matches && !document.hidden && lifecycle === "visible";
  }

  function stopAction() {
    if (state.status === "playing") {
      state.animation.cancel();
      state = { ...state, status: "ready" };
    }

    if (state.status === "loading" || state.status === "building") {
      state.intent = "rest";
    }
  }

  function play() {
    if (!allowed() || state.status === "playing" || state.status === "empty") {
      return;
    }

    if (state.status === "loading" || state.status === "building") {
      state.intent = "slash";

      return;
    }

    const masks = state.masks;

    const keyframes = masks.map((maskImage, index) => ({
      maskImage,
      offset: index / (masks.length - 1),
      easing: "steps(1, end)",
    }));

    const animation = artwork.animate(keyframes, {
      duration: 1000,
      fill: "forwards",
    });

    state = { ...state, status: "playing", animation };
    artwork.dataset.slashState = "playing";
    artwork.dataset.slashCount = String(++plays);
    void animation.finished.then(
      () => {
        if (state.status !== "playing" || state.animation !== animation) {
          return;
        }

        animation.cancel();
        state = { ...state, status: "ready" };
        artwork.dataset.slashState = "ready";
      },
      () => {},
    );
  }

  function buildFrame() {
    pendingFrame = 0;

    if (state.status !== "building" || !allowed()) {
      return;
    }

    const frame = state.masks.length;
    let src = state.prepared?.[frame];

    if (!src) {
      renderReaperSlash(canvas, state.settings, {
        paper: "transparent",
        scale: 0.8,
        boilFrame: frame % 3,
        boilAmount: state.amount,
        slashProgress: frame / 15,
      });
      src = canvas.toDataURL("image/png");
      renders++;
    }

    state.masks.push(`url("${src}")`);
    artwork.dataset.slashFrames = String(state.masks.length);
    artwork.dataset.slashRenders = String(renders);

    if (state.masks.length === 16) {
      const intent = state.intent;
      state = { ...state, status: "ready" };
      artwork.dataset.slashState = "ready";

      if (intent === "slash") {
        play();
      }

      return;
    }

    pendingFrame = requestAnimationFrame(buildFrame);
  }

  function refresh() {
    cancelAnimationFrame(pendingFrame);
    pendingFrame = 0;

    if (!allowed()) {
      stopAction();
      artwork.dataset.slashState = reduced.matches ? "reduced-motion" : "hidden";

      return;
    }

    artwork.dataset.slashState = state.status;

    if (state.status === "building") {
      pendingFrame = requestAnimationFrame(buildFrame);
    }
  }

  function loadPrepared(frames: Frames, prepared: Promise<ReadonlyArray<string> | undefined>) {
    const loading: SlashState = { ...frames, status: "loading", intent: "rest" };
    state = loading;

    const complete = (masks?: ReadonlyArray<string>) => {
      if (state !== loading) {
        return;
      }

      state = { ...loading, status: "building", prepared: masks };
      refresh();
    };

    void prepared.then(complete, () => complete());
  }

  function update(
    settings: Settings,
    boil: SketchRecipe["boil"],
    prepared?: ReadonlyArray<string> | Promise<ReadonlyArray<string> | undefined>,
  ) {
    const monochrome: Settings = {
      ...settings,
      ink: "#000000",
      paper: "transparent",
    };

    const amount = boil.enabled ? boil.amount : 0;
    const key = JSON.stringify([monochrome, amount]);

    if (state.status === "empty" || state.key !== key) {
      stopAction();

      const frames: Frames = {
        key,
        settings: monochrome,
        amount,
        masks: [],
      };

      if (prepared && "then" in prepared) {
        loadPrepared(frames, prepared);
      } else {
        state = { ...frames, status: "building", intent: "rest", prepared };
      }

      artwork.dataset.slashFrames = "0";
    }

    refresh();
  }

  trigger.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "mouse" || event.pointerType === "pen") {
      play();
    }
  });
  trigger.addEventListener("click", play);
  reduced.addEventListener("change", refresh);
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("pagehide", () => {
    lifecycle = "hidden";
    refresh();
  });
  window.addEventListener("pageshow", () => {
    lifecycle = "visible";
    refresh();
  });

  return { update };
}
