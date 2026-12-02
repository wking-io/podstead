# Inkfield

A JavaScript engine and workbench for repeatable, dry-media line drawings and lettering. Inspired by the supplied scribble, cartoon, comic, and tattoo-flash references. Canvas 2D output, with no drawing fonts, stock textures, or runtime dependencies. SVG path geometry can be brought into the engine and given new contours, fills, and shading.

## Interactive agent head

Open `http://localhost:4173/agent-head.html` for the head-only robot. The head stays anchored and turns toward the pointer in yaw and pitch, revealing the appropriate side, roof, or underside. Its deep CRT casing, overhanging brow, eyes, and loose cable are authored geometry. The moving artwork uses one ink, transparent cutouts, a uniform pen weight, and dry edges without hatching.

The preview includes fifteen eye styles, all eleven Podstead palettes plus black on paper, turn range, dry texture, follow delay, pause, a nine-angle pose picker, and a 1920 × 1920 transparent PNG export. Eye changes also apply to the pose sheet and exports. Touch dragging and keyboard arrow keys work; Home faces forward. Reduced-motion preference starts with tracking and eye motion paused. Animation frames stop between gestures and when the document is hidden.

`src/art/agent-eyes.js` defines little ovals, big pupils, half-asleep eyes, CRT blocks, happy arcs, camera lenses, off-kilter eyes, and a focused stare. They share the same screen plane and head geometry. Run `node scripts/render-agent-eyes.mjs` to create the numbered comparison sheets, closeups, individual transparent PNGs, and browser checks in `outputs/agent-eyes/`.

The focused family adds six studies (F1–F6) of lid angle, pupil weight, and asymmetry. Run `node scripts/render-focused-eyes.mjs` for their comparison sheets in `outputs/agent-focused/`. The default is style 09, `joined`: the supplied double-lobed eye reference, reduced 12% from the first study, with tiny, closely spaced pupils. `agent-head.html?eyes=focused` opens the earlier focused expression. Run `node scripts/render-joined-eyes.mjs` for static previews in `outputs/agent-joined/`.

Joined eyes blink every few seconds, occasionally double-blink, and make small glances that return to center. `src/engine/eye-motion.js` provides a seeded performance and the next wake time so the page sleeps between movements. A separate **Pause eyes** control keeps pointer tracking independent. Hidden tabs stop work and resume with open eyes; reduced-motion users can explicitly opt in. The PNG exporter captures the current head and eye pose. Run `node scripts/verify-eye-motion.mjs` for browser lifecycle checks, a motion contact sheet, and a 12-second PNG sequence in `outputs/agent-joined-motion/`.

The integrated lettering studies preserve the individual letter contours from the supplied reference in `src/art/agent-reference-words.js`. `src/art/agent-display-lettering.js` builds their connected ink shadows and defines the original three arrangements plus five tighter top-and-bottom poster variations. Both the head and lettering use `src/engine/dry-ink.js`: solid marks and paper knockouts are drawn first, then one final deterministic paper-tooth pass gives the lettering the same grain as the head without overlapping shadows filling it back in. Grain size follows the projected head scale.

`src/engine/agent-composition.js` caches the lettering, removes rear ink under the complete head silhouette, then draws the head last. Paper cutouts in its eyes and casing stay clear of background letters. Run `node scripts/render-agent-integrated.mjs` for the original layouts in `outputs/agent-integrated-reference/`, or `node scripts/render-agent-posters.mjs` for the five new variants and previous spacing comparison in `outputs/agent-poster-variations/`. Both scripts export paper/pink previews and transparent artwork, and verify foreground occlusion at rest and in a turned, blinking pose. The poster script also checks that the final grain survives overlapping lettering fills. These remain composition studies pending selection; the existing head-only preview is available separately.

`src/art/agent-head.js` defines the curved casing surfaces and attached marks, culls hidden faces, and projects the pose into 2D. `src/engine/head-renderer.js` reuses the engine's carbon stroke preparation and caches the paper grain, avoiding a full pixel texture calculation on every animation frame. `src/agent-head.js` handles pointer input, damping, themes, and preview controls. It does not use the generated concept PNGs.

```js
import { createHeadRenderer } from "./src/engine/head-renderer.js";

const head = createHeadRenderer(canvas, {
  resolution: 960,
  grain: 1.15,
  ink: "#A60079",
  eyes: "joined",
});
head.render(24, -12); // yaw and pitch in degrees
head.setInk("#061986");
head.render(-35, 20, { blink: 0, gazeX: -5, gazeY: -1 });
```

Run `node scripts/verify-agent-head.mjs` with the local server running to verify pointer directions, pause, keyboard, touch dragging, reduced motion, theme colors, deterministic texture, transparent export, and 1440/390/320 layouts. The pose sheet and browser captures are saved in `outputs/agent-head/`. `npm test` also checks face visibility and unclipped geometry across the supported angle range.

## The reaper study

Open `http://localhost:4173/?scene=reaper` for the single-ink adaptation of the supplied `reaper.svg`. The original pose is preserved with selected solid black shadows and one consistent pen weight. Hatching, woodgrain, cracks, minor creases, and fine decorative marks have been removed. Every retained stroke uses `uniform: true`: pressure swells, taper, and nib-angle width changes are disabled while hand drift and dry edges remain. The artwork is authored in `src/art/reaper.js` using only black pigment and paper knockouts.

`outputs/reaper/` contains the 2700 × 3339 transparent PNG, paper preview, saved recipe, and plain scene JSON. `reaper-hand-drawn.svg` is a drop-in 262 × 324 SVG **containing the transparent PNG**, preserving the dry texture; it is not editable vector paths. Run `node scripts/render-reaper.mjs` while the development server is running to regenerate these exports and verify that every nontransparent pixel uses black RGB values.

The geometry helper `pathContours(d, step)` supports absolute `M`, `L`, `C`, and `Z` commands and returns separate `{ points, closed }` contours. It reads geometry only. Assign each contour's ink/paper role explicitly; this is not an automatic stylistic conversion of arbitrary SVGs.

## The kitchen sink study

Round three is at `http://localhost:4173/sink-refinements.html`: five variations combining D's pen lettering and cross handles with B's angular water. Each faucet is centered on the rear deck and has a separate handle on both sides. The variants explore a direct blend, softer elbows, a taller tap, a low/wide profile, and deeper shadows. The comparison page keeps the original D beside each candidate and supports the pink theme, transparent downloads, and live presets `?scene=sink-d1` through `?scene=sink-d5`.

`src/art/sink-refinements.js` reuses D's actual sink and lettering geometry, copies its cross-handle paths to two separate mounts, and projects B's water into the new spout positions. Run `node scripts/render-sink-refinements.mjs` and `node scripts/verify-sink-refinements.mjs` to regenerate and check this round. Files are in `outputs/sink-refinements/`; earlier rounds remain available.

Round two is at `http://localhost:4173/sink-studies.html`: four separately authored alternatives, compared with the current reaper. A uses soft cartoon contours and outlined bubble letters; B uses angular forms and large black masses; C exaggerates the rounded shapes; D reduces the drawing to spare contours and pen lettering. All retain a single pen weight, the two face inscriptions in perspective, and running water. The page switches between black on paper and the pink theme, offers enlarged comparisons, and links to each live workbench preset (`?scene=sink-a` through `?scene=sink-d`).

The studies live in `src/art/sink-studies.js`. Their lettering reuses the reaper's authored glyphs and extends them for the sink's phrases. `node scripts/render-sink-studies.mjs` regenerates all four previews, 2700 × 2970 transparent PNGs, scene data, and the comparison sheet in `outputs/sink-studies/`. `node scripts/verify-sink-studies.mjs` checks the comparison page and presets. The original sink below is retained as the first study.

Open `http://localhost:4173/?scene=sink` for the sink based on the supplied perspective sketch. It uses the reaper's single pen weight, carbon contours, wax fills, and transparent paper knockouts, with the stronger grain used on the Podstead landing page. The faucet includes a running stream, splash, and drain. No hatching is used.

`src/art/sink.js` authors the sink geometry. `src/art/sink-lettering.js` contains hand-authored block letters; no font is used. “EVERY FEATURE” and “YOU NEED” are projected onto their respective faces with `projectFace(quad)`, a reusable projective mapping from unit-square coordinates to four clockwise face corners. This keeps the letters' baselines and verticals in the same perspective as the sink.

`node scripts/render-sink.mjs` regenerates a 2700 × 2880 transparent black PNG, a 900 × 960 pink theme preview, a paper preview, and the saved recipe in `outputs/sink/`. `node scripts/export-sink-svg.mjs` produces a transparent, editable SVG in `#A60079`; each ink mark is an outlined vector path and the dry grain consists of actual vector cutouts. It contains no embedded raster image. Both scripts require the local server to be running.

## Run

```sh
npm install
npm run dev
# http://localhost:4173
```

The local server binds to `127.0.0.1`. The browser app is static ES modules and can also be hosted with any static server. Use HTTP, rather than opening `index.html` as a file.

## Four invented dry tools

| Tool          | Job                             | Behavior                                                                   |
| ------------- | ------------------------------- | -------------------------------------------------------------------------- |
| Carbon liner  | Contours and small details      | Dense black, pressure swells, restrained taper, lightly fractured edges    |
| Wax pencil    | Black masses and emphatic marks | Broad deposit, blunt ends, rough edges, white paper flecks                 |
| Soft graphite | Hatching and secondary lines    | Softer opacity, more visible tooth, gradual buildup on overlap             |
| Worn chisel   | Lettering and gestures          | Direction-sensitive width from a fixed angled nib, interrupted dry deposit |

These are deliberately tuned hybrids, not simulations of particular commercial products. Carbon contours plus wax black masses are the default combination; graphite provides shading, and the chisel provides a different lettering voice.

## JavaScript API

```js
import {
  render,
  curve,
  ellipse,
  lettering,
  hatch,
} from "./src/engine/index.js";

const scene = {
  width: 900,
  height: 980,
  marks: [
    {
      kind: "stroke",
      id: "arrow/shaft",
      points: curve([
        [120, 220],
        [280, 150],
        [480, 180],
      ]),
      tool: "carbon",
      width: 5,
    },
    {
      kind: "stroke",
      id: "arrow/head",
      points: [
        [430, 140],
        [480, 180],
        [430, 215],
      ],
      tool: "wax",
      width: 7,
    },
    ...lettering("HELLO, HUMAN!", {
      id: "title",
      x: 450,
      y: 350,
      size: 58,
      width: 6,
      align: "center",
      seed: "hello-01",
      tool: "chisel",
    }),
    ...hatch(ellipse(450, 650, 140, 80), {
      id: "shadow",
      seed: "hello-01",
      spacing: 5,
      angle: -Math.PI / 3,
      width: 1.4,
    }),
  ],
};

const stats = render(document.querySelector("canvas"), scene, {
  seed: "hello-01",
  tool: "carbon", // default for marks without an explicit tool
  width: 1, // multiplier of authored mark widths
  pressure: 1, // overall pressure multiplier
  wobble: 0.85, // slow, correlated hand drift
  grain: 0.9, // paper tooth / dry contact
  paper: "ivory", // ivory | white | grey | transparent
  ink: "#171915",
  accent: "#bfd453",
  scale: 2, // logical coordinates stay unchanged; output is 1800 × 1960
});
```

Marks are plain, serializable data. Each mark has a unique nonempty `id`, a `kind` (`stroke` or `fill`), and `points`. Points are `[x, y]` or `[x, y, pressure]`; pressure is interpolated by distance. A single point produces a dot. Use `closed: true` for closed contours. `fill` marks close automatically.

Optional mark fields:

- `width`: logical page units, before the global width multiplier. Defaults to the tool's native width.
- `tool`: one of the four tool IDs. Explicit tool choices are retained when the default tool changes.
- `pressure`: multiplier for this gesture.
- `color`: a CSS color, `accent` to use the shared accent, or `paper` to knock out earlier marks. Knockouts reveal real transparency when exported without paper.

`curve(points, { closed, tension })` creates Catmull–Rom gesture points. `ellipse` and `transform` provide basic geometry. These helpers do not themselves add grain or hand drift. The renderer applies those in logical page space. `hatch` creates separate strokes clipped to a simple polygon, including concave shapes; the nib and hand drift may extend beyond the mathematical centerline boundary.

`lettering` uses an original, authored stroke alphabet. It supports A–Z, 0–9, spaces, line breaks, and `. , ! ? - + / : ' &`. Lowercase and accented Latin letters normalize to capitals; unsupported glyphs become question marks. `size` is cap height, `tracking` is proportional spacing, and `looseness` controls character rotation, height, and baseline variation. Pass the same seed to lettering and rendering to preserve a complete edition.

## How a mark is made

1. **Gesture:** resample by distance so a line's behavior is independent of how many source points were used.
2. **Hand:** add low-frequency lateral drift, finer corrections, pressure variation, and entry/exit taper. A mark's ID isolates its random stream.
3. **Contact:** construct an asymmetric ribbon with a tool-specific nib profile. Pressure changes its width; the chisel changes width with direction.
4. **Deposit:** sample the same page-coordinate paper field for every mark. Fibers affect opacity; overlapping strokes accumulate pigment instead of erasing each other.
5. **Paper:** composite onto subtly textured ivory, white, grey, or no background. All grain scales in logical page coordinates.

This is a deliberately stylized model. It does not simulate fiber deformation, changing nib orientation, graphite smearing, or ink chemistry. Freehand uses a lightweight live preview while the pointer is down and the complete dry-media renderer on release. A changed global hand setting re-renders all freehand marks; each stroke retains its selected tool.

## Calibration and iteration

The starting point prioritizes the bold cartoons and dry flash-sheet linework in references 3–4. The tool study covers reference 1's gestures. The creature explores the hatching and black/bright contrast in reference 2; its illustration complexity is much lower than that reference.

Keep `FIELD-028` fixed when comparing changes. Assess at the intended display size, then use **Inspect texture** to examine edges at native pixels. Change one parameter at a time:

1. **Silhouette and construction:** do the gestures themselves look drawn? Texture cannot repair mechanical geometry.
2. **Line weight and pressure:** is there enough separation between silhouette, detail, and black masses?
3. **Hand drift:** add small deviations without producing uniform waviness.
4. **Paper tooth:** allow interrupted edges while retaining readable dark forms.
5. **Repeated editions:** try multiple seeds and phrases; the recognizable style should survive.

Use **Save recipe** to preserve the seed, settings, scene, lettering, and freehand marks. Recipes are versioned and rejected if incompatible. The workbench also restores the last session from local storage when available. For reusable custom scenes, save your plain scene object as JSON alongside the settings. The app's recipe importer accepts its built-in scenes and freehand strokes, not arbitrary scene definitions.

The seed is deterministic within this engine version and a given browser's Canvas implementation. Pixel-for-pixel identity across browsers or future engine revisions is not guaranteed. Preserve exported PNGs for archival originals.

This is a first calibrated implementation, not a finished match to every reference. New subject matter needs authored paths (or your freehand input); this is not a text-to-image generator. The next useful refinement is art-directed feedback on specific exported marks: too smooth, too shaky, too light, too uniformly worn, or too mechanically constructed.

## Files and checks

- `src/engine/`: reusable renderer, geometry, lettering, hatching, brushes, seeded randomness.
- `src/art/scenes.js`: original example illustrations, kept separate from the engine.
- `src/app.js`: workbench, recipe import/export, PNG output, pointer input.
- `public/references/`: the four user-supplied references for local comparison.
- `outputs/inkfield/`: rendered samples and browser verification captures.

```sh
npm test                 # geometry, determinism, pressure, closed seams, hatching, lettering
npm run test:browser     # browser integration, exports, recipes, drawing, responsive layout
```

The browser checks use installed Google Chrome by default. Set `PLAYWRIGHT_BROWSER` to a Playwright browser executable path if needed. No external fonts, images, or APIs are used to generate the drawings. The included reference photos remain user-provided material and are not licensed as part of the original engine code.
