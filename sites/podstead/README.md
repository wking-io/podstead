# PODSTEAD — Elastic type

A standalone browser tool for folding and rippling text into stretched letterforms and oval echoes. It starts with the PODSTEAD wordmark supplied in the task.

Run `npm ci`, then `npm run dev`. Build with `npm run build`; run the browser and screenshot suite with `npm test`.

- Stretch, ripple, wave count, echoes, phase, and letter height update the canvas immediately.
- Distortion defaults to the word's two outer ends. Choose either end individually or the whole word. End reach is a percentage of the word width measured inward from each selected end; Falloff controls how quickly it fades.
- Presets and the original/effect switch provide comparison points.
- PNG export supports 1200, 2400, and 3600 px widths, custom colors, and transparency.
- The supplied Die Grotesk sample is a raster wordmark, not a font. Other words use the explicitly labeled Arial preview until the user loads an OTF, TTF, WOFF, or WOFF2 font. Uploaded fonts are used only in the current browser tab.
- Source image resolution limits the detail of enlarged exports. Loading the original font renders editable text from the font. PNG is the only export format.

The controls use R2cast's shared Kumo composition. `packages/ui/src` here is a generated, self-contained snapshot of the parent repository's shared foundation. Edit the parent files and run `npm run sync:ui` from this directory; do not fork the snapshot's styles. The standalone recipe's scope, maturity, and evidence are recorded in the shared registry. This tool is not an R2cast server task or inline MCP App.

The test suite exercises Chromium and WebKit interactions, font errors and recovery, empty text, image-load recovery, exported PNG dimensions and alpha, accessibility scans, and mobile overflow. macOS Chromium screenshots cover 320, 390, and 1280 px in light/dark plus expanded controls, an error, and keyboard focus. Inspect changes before updating references; run ordinary tests afterward. Automated checks do not replace physical-device or assistive-technology testing.

The inverse renderer uses sinusoidal horizontal displacement with a circular vertical envelope to create rounded folds, plus adjustable vertical ripples. Each deformation term is multiplied by a compact raised-cosine envelope: `w(d) = ((1 + cos(πd/r)) / 2)^p` for `0 < d < r`, `1` outside the selected end, and exactly `0` at and beyond `r`. Here `d` is inward distance as a fraction of word width, `r` is End reach, and `p` is Falloff. Phase is measured inward from each end and horizontal displacement is mirrored, so the two deformation fields are symmetric. The original glyph shapes remain different.

Word size and position stay fixed when the effect changes. Displacement is bounded by the available margins instead of shrinking the text. The center and any unselected end remain pixel-identical to the original; browser tests compare those regions even at extreme controls. Output sampling is bilinear. Rendering and export run locally; no backend or uploaded font storage is used.
