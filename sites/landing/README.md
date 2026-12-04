# Podstead landing page

A standalone Vite + TypeScript landing page implementing the [Figma frame](https://www.figma.com/design/99kd9aDiTeDn2gmjlGUoiR/wking.dev?node-id=2308-535).

Requires Node.js 24.22.0+ LTS or 26.12.0+.

```sh
cd sites/landing
npm ci
npx playwright install chromium
npm run dev
```

Preview: http://127.0.0.1:5180

## Verification

For an ordinary landing-page change, build once and run the five essential smoke checks:

```sh
npm run build
npm test
```

These check responsive/accessibility and footer layout at 320, 390 and 1512 px (including dark system appearance), actual setup-prompt copying, and footer links with hover/keyboard behavior. They run in Chromium against the built page, with no Worker database or development hot reload. Phone and desktop visual review still matters for artwork quality.

The responsive checks also cover footer placement, matching drawing ink and touch-sized targets; there is no separate duplicate footer viewport matrix. Light and dark appearance share the same palette, so every viewport is not repeated in both modes.

Run additional checks only for the code being changed:

| Change                                    | Additional check                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------- |
| Copy-button or other interaction behavior | `npm run test:all -- test/button-copy.spec.ts` (or the affected spec)                 |
| Frame loading or playback                 | `npm run test:all -- test/prepared-artwork.spec.ts` and `npm run test:production`     |
| Drawing geometry                          | `npm run test:artwork`                                                                |
| Animation hot paths or lifecycle          | The affected browser spec and `bench/landing-sketch.spec.ts` from the repository root |

`test:all` retains the Chromium/WebKit regression suite for broader runtime work. If the development server is already running, use `LANDING_BASE_URL=http://127.0.0.1:5180 npm run test:all -- test/<name>.spec.ts`. Do not rebuild while browser tests are running. `test:production` reuses the existing build for the two-browser first-loop rendering regression; it does not build a second time. Website CI retains this release check.

Do not run the root task-app visual suite, Worker tests or performance benchmarks for landing copy, color, spacing or stroke-weight edits. Reuse passing checks until a relevant change needs another run.

## Design and assets

The artwork build uses Chromium to render the fixed animation frames from the approved recipe. It writes ignored, content-addressed PNG masks and a generated manifest before development or production bundling. Lossless indexed encoding preserves every alpha value. Each drawing's resting pose is the page's first frame. Small alpha previews are inlined in the HTML as indexed PNG data: the robot's resting head at 520 px with 16 levels, and frame 0 of the sink, reaper and cloud at 450 px with 8 levels. A style block at the end of the HTML defines these masks with the robot first, so the stream carries the wordmark and button, then the drawings, and only then the script. Because no still is a network request, all four drawings paint with the HTML on the first load and on every reload, cached or not. After the page `load` event, browsers fetch each animation frame once, including frame 0, and decode it into a local blob URL for playback, so CSS masks never need another network request as frames change. Prepared images stay available for the document lifetime. If preparation fails, all created blob URLs are revoked and the original renderer takes over. The interactive robot still renders at runtime and replaces its preview in the same frame it first draws; at display size the preview matches that frame within grain-level resampling. `test/prepared-artwork.spec.ts` checks source-pixel equality, loading, failure, early interaction, superseded preparation, and suspension. `test:production` checks every frame of the first water loop in the optimized production build, with repeat network requests held back to expose blank masks.

The [Podstead landing](https://www.figma.com/design/cdJi2li2HLuLc5HybDfHpM) file holds the current frames: `Landing / Desktop 1512×982` (node 3:12) and `Landing / Mobile 390×844` (node 3:214). The page reproduces each frame's geometry exactly at its size. The selected palette remains the same in light and dark system appearance.

- `src/artwork.ts` composes the 16 original wordmark layers and the button's original exported assets. `scripts/generate-themes.mjs` inlines each SVG's paths at its native root dimensions and maps its colors to the `--theme-*` properties, so the wordmark and button icons paint with the HTML and follow the active theme. All path geometry and layout stay identical. Their Figma node IDs are retained at each callsite.
- `public/figma/` holds all 26 unmodified source SVG files, including the fourth agent icon's mask. No expiring Figma asset URLs are used at runtime.
- `src/themes.ts` is the palette catalog. `scripts/generate-themes.mjs` generates color variants in `public/themes/` and a small bootstrap script, inlined in the HTML head, before development and production builds. Generated assets are ignored by Git. A visitor's first load uses Original; each later load picks another theme that differs from the last one, tracked in `localStorage` under `podstead:theme`. Without storage, the page stays on Original. Clicking the cloud drawing (or focusing it and pressing Enter/Space) applies the next theme in the catalog without a reload and records it, so the next reload keeps rotating from there.
- Each generated theme includes a square favicon with the landing artwork’s P fill and 3.5-unit stroke layers centered on the theme background, using their original relative alignment. The page updates its favicon when the active theme changes.
- `src/style.css` controls the layout, button extrusion, focus treatment, and feedback. Space Grotesk Bold is served locally as `public/fonts/SpaceGrotesk-Bold-latin.woff2`, an 11 KB Basic Latin subset of `public/fonts/SpaceGrotesk-Bold.ttf` (copied from Downloads/Fonts to match the Figma button typography). The subset keeps hinting and kerning and renders pixel-identically to the TTF. Regenerate it with `pyftsubset public/fonts/SpaceGrotesk-Bold.ttf --unicodes="U+0020-007E,U+00A0,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026" --layout-features='*' --legacy-kern --hinting-tables='*' --drop-tables= --name-IDs='*' --notdef-outline --glyph-names --flavor=woff2 --output-file=public/fonts/SpaceGrotesk-Bold-latin.woff2` from fontTools with Brotli. The wordmark is vector artwork, not live font text.
- `public/setup.md` is the onboarding guide. The button copies its URL on the current origin and a raw GitHub fallback.
- The earlier headphone interaction remains in `src/cord.ts` and `src/stickers.ts` with its demo audio and tester font. It is not imported or rendered by this Figma landing page.

## Permanent design

The public page always uses **Original**: pink `#FF4ECF` with artwork ink `#A60079`. The bootstrap applies it before the page renders. `vite.config.ts` renders the page markup from `src/landing-markup.ts` into `index.html` and inlines the stylesheet in production, so the wordmark, button and still drawings are in the first frame without JavaScript. Earlier browser-saved theme, sketch and layout drafts are ignored. The theme picker, sketch controls, inspector, layout handles and copy toolbar are not mounted or bundled with the public page.

`src/artwork-playback.ts` starts all four illustrations directly from `defaultRecipe()` in `src/sketch-settings.ts`. Carbon liner, seed `REAPER-028`, width/pressure 1, wobble 1.2, grain 1.5 and texture size 3.4 are fixed. Line boil stays enabled at amount 0.7 and 6 fps. Artwork remains transparent. The original development editor modules remain in source for future design work, separate from the public entry point.

## Copy interaction

The label reads **Get Started For Free** at rest, **Copy setup prompt** on hover or keyboard focus, and **Prompt copied** after a successful copy. Each change slides the old label upward and the new label in from below through a 24px clipping window inside the button face. Reduced motion swaps the label immediately. Label changes leave the button geometry and icons fixed; pressing still compresses the front face toward the stationary back.

`button-copy.ts` owns `ready → copying → copied` or `failed`. Copying starts immediately without opening a dialog or toast. If the Clipboard API is unavailable, a temporary offscreen selection attempts direct copying and restores focus. If both methods fail, the button says **Copy failed — retry**. Repeated activation during copying is ignored; completions are matched to their request and page navigation invalidates pending work. Success stays visible for five seconds, then returns to the appropriate hover/focus/rest label.

Tests cover native copying, fallback, failure and retry, single-flight requests, stale completions, masked animation, interrupted hover, reduced motion, fixed press geometry and phone/desktop accessibility in Chromium and WebKit.

The website drawing runtime is a private local dependency in `vendor/inkfield`. It contains only the source needed by the landing page and rebuilds before development and production builds. The standalone Inkfield tool is not included. Run `npm run test:artwork` for its geometry and motion checks.

Colors match the finalized artwork layers in [Paper](https://app.paper.design/file/01M8SV5JCMS32MMAHQVKNZ4B1Y/p-1-0). Illustration ink uses each frame's final fill, including direct layer overrides. The dark faces of the wordmark, the button's side and the agent icons always use the theme's `outline` color, the same as every stroke; there is no separate shadow color. `test/themes.spec.ts` checks this in every theme.

| Theme          | Background | Artwork |
| -------------- | ---------- | ------- |
| Original       | #FF4ECF    | #A60079 |
| Cobalt Club    | #2342F5    | #15226B |
| Festival       | #FF6B45    | #A22100 |
| Electric Plum  | #312061    | #7867CE |
| After Hours    | #151A33    | #38409C |
| Jungle Rave    | #006847    | #003423 |
| Purple Haze    | #4F2575    | #1B102C |
| Azure Cream    | #215AD2    | #102D69 |
| Violet Fizz    | #6B36D8    | #341671 |
| Cream Heat     | #F05B24    | #812909 |
| Turquoise Fizz | #E7A81F    | #76550D |

## Agent First

The approved tight C layout with the larger robot head sits at the top left. Phones keep it beside the sink above the wordmark. Its letter shapes are JavaScript geometry, with the head silhouette always clearing the lettering behind it. The head and lettering share a final dry-ink texture pass; the fixed sketch recipe and theme ink apply. Its grain uses the same paper texture as the reaper, applied once across the complete robot and lettering.

`src/agent-preview.ts` adds the existing three-pass boil, pointer tracking, and occasional blinks/glances. Lettering is cached by boil frame; resting head frames are reused. Reduced motion pauses the boil, tracking, and eye motion. Hidden pages suspend drawing and timers.

The robot, intermediate layers, pixel texture, and resting-frame snapshots request `willReadFrequently` when their 2D contexts are first created. These canvases are copied repeatedly during compositing; the read-optimized backing avoids multi-second `drawImage` stalls observed in Linux WebKit. Keep the hint consistent across the source and destination contexts. Artwork geometry, resolution, grain, and animation timing are unchanged.

## Artwork placement

The page is a fixed design frame centered in the viewport: 1512 × 982 above 760px wide, 390 × 844 at 760px and below. The wordmark, button and drawings sit at their Figma positions inside the frame, so every part keeps the same offset from the viewport center. Extra height or width becomes theme background around the frame; nothing moves toward the edges.

The frame is never enlarged. When the window is narrower or shorter than the design, CSS scales the whole frame uniformly to fit, so parts keep their proportions and never overlap. The scale stops at 0.62 on desktop and 0.775 on phones, where the button is 44px tall; shorter windows scroll instead. `.landing` computes the scale in CSS from `100vw` and `100svh` (`tan(atan2())` turns the length ratio into a number).

`src/landing-markup.ts` writes each profile's frame size and drawing placement from `defaultLayout` in `src/layout-settings.ts` into a style block in the HTML head, with one media query per profile. Positions are drawing centers as percentages of the design frame, width is a percentage of its width, and rotation is in degrees. No script positions anything, so nothing moves when JavaScript starts. Resizing does not rebuild drawing pixels.

## Running water and scythe slash

The sink loops twelve authored water poses: the stream travels downward, droplets arc into the basin, and ripples spread from the impact. Its body and lettering retain the shared three-pass line boil. At the default boil speed, water loops once per second; the permanent motion settings also control the water.

Hover over the reaper, tap it, or focus it and press Enter/Space to swing the scythe. The gripping hand follows a wind-up, fast sweep with one tapered outline and a clean background-colored interior, then returns to the exact resting drawing. The outline follows the blade tip’s actual sweep and perspective, with its leading point moving right; it disappears before the return swing. Repeated activation during the one-second action is ignored. The sixteen action masks are cached. The scythe, grip and slash render in front of the body and hat; the interaction target follows the approved responsive placement.

Both effects use the current theme ink and sketch texture with transparent backgrounds. Reduced motion keeps still artwork; hiding or leaving the page cancels an active slash without replaying it on return.

## Social previews

`public/social/podstead-og.png` and `public/social/podstead-og.mp4` share a 1200 × 630 composition: the original wordmark and four sketches on the permanent pink palette, without the button. The silent H.264 video loops for six seconds at 30 fps, with the shared line boil, a turning and blinking robot head, and running water. The HTML includes absolute production Open Graph image/video URLs and a large-image Twitter card.

The checked-in media ships with normal builds. To regenerate it after artwork changes, install FFmpeg and the Playwright Chromium browser, then run:

```sh
npm run render:social
```

Use `npm run render:social -- --still` for just the PNG. `scripts/social/scene.ts` reuses the landing wordmark and drawing runtime; `scene.css` adapts their placement to the share-card dimensions. The renderer samples deterministic frames, checks that every sketch moves and that the loop returns to the exact first frame, then encodes the MP4 with fast-start playback and BT.709 color metadata. Rendering does not require a running development server.

## Cloudflare preview Worker

From the repository root, run `npm ci`, then `npm --prefix sites/landing ci`. Verify with `npm --prefix sites/landing run check:deploy` and publish with `npm --prefix sites/landing run deploy:preview`. The `cf` CLI builds the page before uploading static assets to the dedicated `podstead-landing-preview` Worker; no production routes or podcast storage are used. The preview includes a no-index header. It uses the same permanent design without editor panels. The unused trial font from the earlier local prototype is excluded from Git and Worker uploads.

The preview Worker is defined in `cloudflare.config.ts` and built with the Cloudflare Vite plugin. Authenticate with `npx cf auth login` from this directory. Build output lives in `.cloudflare/output/v1/`; the build also exports `dist/` for the combined website.

## Source and docs links

The footer follows the full-height landing section, so it is revealed by scrolling on desktop and mobile. A drawn divider separates the footer from the landing section. “Podstead ©” with the current browser year is drawn on the left. Two small sketch icons form a horizontal row on the right: the open book comes first and links to `https://podstead.wking.dev/docs/`, followed by GitHub linking to `https://github.com/wking-io/podstead`. A small “Docs” label appears to the left on hover or keyboard focus; GitHub has no visible label. Touch keeps the Docs label hidden at rest. The label is authored pen strokes, not font text.

`vendor/inkfield/src/art/navigation.js` uses the same seeded dry-media renderer and three-pass boil as the illustrations. The GitHub silhouette is based on the [official GitHub logo artwork](https://brand.github.com/foundations/logo); the book and lettering are authored geometry. Build-time masks preserve transparent backgrounds and follow the selected theme ink. Navigation reuses the existing playback cache, including reduced motion and page suspension.

The footer divider and copyright use the same dry-media renderer and three-pass, 6 fps boil as the illustrations. The divider uses prepared masks; copyright draws three cached masks from the current browser year on page load. Accessible text carries the same wording. Reduced motion and suspension use the existing playback lifecycle.
