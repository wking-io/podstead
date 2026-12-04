import { render } from "../engine/renderer.js";
import { reaper, REAPER_SETTINGS } from "../art/reaper.js";
import { buildSink } from "../art/sink.js";
import { boilScene } from "../engine/boil.js";
import { runningWater, slashingReaper } from "../art/landing-motion.js";

import {
  githubIcon,
  docsIcon,
  docsLabel,
  footerCopyright,
  footerDivider,
  pencilToggleFill,
} from "../art/navigation.js";

const sinkSettings = { ...REAPER_SETTINGS, seed: "SINK-REFINED-028", textureScale: 1.2, grain: 0.9 };

function renderArtwork(canvas, scene, defaults, settings, options) {
  scene.marks = scene.marks.map((mark) =>
    mark.color === "paper"
      ? mark
      : {
          ...mark,
          tool: mark.kind === "stroke" ? settings.tool : "wax",
          color: settings.ink,
        },
  );

  const drawing = boilScene(scene, {
    seed: settings.seed,
    frame: options.boilFrame ?? 0,
    amount: options.boilAmount ?? 1,
  });

  return render(canvas, drawing, {
    ...defaults,
    ...settings,
    ...options,
  });
}

export function renderReaper(canvas, settings, options = {}) {
  return renderArtwork(canvas, reaper(), REAPER_SETTINGS, settings, options);
}

export function renderRunningSink(canvas, settings, options = {}) {
  return renderArtwork(
    canvas,
    runningWater(buildSink(), (options.motionFrame ?? 0) / 12),
    sinkSettings,
    settings,
    options,
  );
}

export function renderReaperSlash(canvas, settings, options = {}) {
  return renderArtwork(
    canvas,
    slashingReaper(reaper(), options.slashProgress ?? 0),
    REAPER_SETTINGS,
    settings,
    options,
  );
}

export function renderGithubIcon(canvas, settings, options = {}) {
  return renderArtwork(canvas, githubIcon(), {}, settings, options);
}

export function renderDocsIcon(canvas, settings, options = {}) {
  return renderArtwork(canvas, docsIcon(), {}, settings, options);
}

export function renderDocsLabel(canvas, settings, options = {}) {
  return renderArtwork(canvas, docsLabel(), {}, settings, options);
}

export function renderFooterCopyright(canvas, settings, options = {}) {
  return renderArtwork(canvas, footerCopyright(new Date().getFullYear()), {}, settings, options);
}

export function renderFooterDivider(canvas, settings, options = {}) {
  return renderArtwork(canvas, footerDivider(), {}, settings, options);
}

export function renderPencilToggleFill(canvas, settings, options = {}) {
  return renderArtwork(canvas, pencilToggleFill(), {}, settings, options);
}
