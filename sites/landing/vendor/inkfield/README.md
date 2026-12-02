# Inkfield drawing runtime

A bundled copy of the user's Inkfield JavaScript engine and the reaper and sink geometry, exported from `sites/inkfield`. This package runs entirely locally and requires no running Inkfield server. The contours keep one pen weight; the selected tool controls contour texture, while shadow fills retain wax pencil texture.

Source files are `src/engine/{renderer,brushes,geometry,random,svg-path,boil}.js` and `src/art/{reaper,reaper-paths,reaper-lettering,sink-studies,sink-studies-lettering,sink-refinements}.js`. `outputs/podstead-controls/inkfield-entry.js` in Inkfield is the adapter, bundled with esbuild as ESM. Rebuild this package when the engine or authored drawing changes. Version 0.1.1 adds texture scale while retaining the existing default appearance at scale 1.

The reaper composition includes authored bubble-outline lettering for “SLASH YOUR / HOSTING COSTS”. The letter contours use the same seeded dry-media renderer, uniform pen width, theme ink and live controls as the figure. Transparent knockouts keep the words clear across the lower robe. No font or external image is loaded.

The sink uses the approved `sink-d2` refinement, including “EVERY FEATURE / YOU NEED” lettering. `renderSink` and `renderReaper` share rendering options; both respond to the page’s drawing and boil controls, with separate frame caches. The static PNG masks remain as initial fallbacks.

Line boil renders three independent pen passes over fixed guide paths (`boilFrame` 0–2 and `boilAmount` 0–2.5). Each stroke gets its own seeded tracing drift along its length, a small pen-placement offset, and new dry-edge marks. Coincident fills and cutouts follow their matching outline pass. Separate strokes do not share a page-wide displacement field. Stroke widths and the paper grain seed stay fixed. The page caches the three transparent renders and plays discrete masks at the selected speed; reduced motion and page visibility stop playback. Saved recipes include the `boil` preference; older recipes acquire its defaults without losing drawing settings. PNG export remains a still of frame zero.

Agent First uses `src/art/{agent-head,agent-eyes,agent-display-lettering,agent-reference-words}.js` and `src/engine/{agent-composition,head-renderer,dry-ink,eye-motion}.js` from Inkfield. The current complete bundle entry is `outputs/agent-landing/agent-entry.js`. Its `createLandingAgent` export selects the approved tight-stack C composition with an 800-unit head. It preserves paper knockouts before applying one shared tooth pass, so lettering shadows retain grain. It uses the same independent stroke retracing as the other drawings, and exposes pose/eye controls and cached lettering to the landing page scheduler.

Cloud listener uses the approved `cloud-b4` drawing and hand-authored arc lettering from Inkfield's `src/art/cloud-b-{studies,lettering}.js`, with the headphone strap shadow removed. `outputs/landing-layout/cloud-entry.js` builds the additive `dist/cloud.js` adapter with the same renderer and independent line boil. `renderCloud` shares the sketch options and theme mask behavior. Its initial fallback is `public/artwork/cloud.png`.

`src/art/landing-motion.js` authors the running-water and scythe-action poses. `renderRunningSink` accepts `motionFrame` 0–11; `renderReaperSlash` accepts `slashProgress` 0–1. Both use the same deterministic dry-ink rendering and boil options as the still illustrations. The landing page caches twelve water masks and sixteen scythe masks rather than redrawing on animation ticks. Rebuilding `dist/index.js` from the complete agent entry must retain the additive `renderCloud` export from `./cloud.js`.

## Rebuild from this repository

The editable engine, authored artwork, workbench and study scripts live in `sites/inkfield`. From the repository root, run `npm ci`, then `npm --prefix sites/inkfield run build:landing`. The entry point is `sites/inkfield/src/landing/index.js`; it exports all four drawings and their motion helpers. Run `npm --prefix sites/landing run build` afterward. Historical paths under `outputs/` above describe the original local exports; they are not needed for rebuilding.
