export { BRUSHES, PAPERS } from "../engine/brushes.js";

import { render } from "../engine/renderer.js";
import { reaper, REAPER_SETTINGS } from "../art/reaper.js";
import { SINK_REFINEMENTS } from "../art/sink-refinements.js";
import { boilScene } from "../engine/boil.js";
import { runningWater, slashingReaper } from "../art/landing-motion.js";

import {
  githubIcon,
  docsIcon,
  sourceLabel,
  docsLabel,
  footerCopyright,
  footerDivider,
  pencilToggleFill,
} from "../art/navigation.js";

const sink = SINK_REFINEMENTS.find((study) => study.id === "sink-d2");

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

export function renderSink(canvas, settings, options = {}) {
  return renderArtwork(canvas, sink.build(), sink.settings, settings, options);
}

export function renderRunningSink(canvas, settings, options = {}) {
  return renderArtwork(
    canvas,
    runningWater(sink.build(), (options.motionFrame ?? 0) / 12),
    sink.settings,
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

export function renderSourceLabel(canvas, settings, options = {}) {
  return renderArtwork(canvas, sourceLabel(), {}, settings, options);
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
