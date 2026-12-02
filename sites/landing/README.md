# Podstead landing page

A standalone Vite + TypeScript landing page implementing the [Figma frame](https://www.figma.com/design/99kd9aDiTeDn2gmjlGUoiR/wking.dev?node-id=2308-535).

Requires Node.js 24.11.1 or newer.

```sh
cd sites/landing
npm ci
npm run dev
```

Preview: http://127.0.0.1:5180

```sh
npm run build
npm test
```

## Design and assets

The 1512 × 982 reference has a pink background, a centered extruded Podstead wordmark, and a single Get Started For Free button. The implementation matches the reference geometry at that size and adapts the spacing and scale for phones. The selected palette remains the same in light and dark system appearance.

- `src/artwork.ts` composes the 16 original wordmark layers and the button's original exported assets. The SVG files are loaded externally using their native root dimensions. Theme generation changes only fill and stroke colors; all path geometry and layout stay identical. Their Figma node IDs are retained at each callsite.
- `public/figma/` holds all 26 unmodified source SVG files, including the fourth agent icon's mask. No expiring Figma asset URLs are used at runtime.
- `src/themes.ts` is the palette catalog. `scripts/generate-themes.mjs` generates color variants in `public/themes/` and a small, blocking `public/theme-init.js` script before development and production builds. Generated assets are ignored by Git.
- Each generated theme includes a square favicon with the landing artwork’s P fill and 3.5-unit stroke layers centered on the theme background, using their original relative alignment. The page updates its favicon when the active theme changes.
- `src/style.css` controls the layout, button extrusion, focus treatment, and feedback. Space Grotesk Bold is served locally from `public/fonts/SpaceGrotesk-Bold.ttf`, copied from Downloads/Fonts to match the Figma button typography. The wordmark is vector artwork, not live font text.
- `public/setup.md` is the existing agent-friendly installation guide. The button copies a prompt with this guide's URL on the current origin.
- The earlier headphone interaction remains in `src/cord.ts` and `src/stickers.ts` with its demo audio and tester font. It is not imported or rendered by this Figma landing page.

## Visit themes

**Original** is the permanent default. The arrow buttons and theme dropdown still switch all artwork and page colors immediately. An explicit selection is saved under `podstead:theme-choice` and reused on future visits; visiting again no longer randomly selects a palette.

`src/theme-bootstrap.ts` records the last theme under `podstead:theme` in localStorage. Only IDs in the current catalog are accepted. Missing, unrecognized, or inaccessible storage falls back to Original; clearing site data starts a new first visit. Recognition is per browser profile and origin, without an account or server tracking.

The bootstrap runs in the document head before the application, setting the background, palette CSS color tokens, browser theme color, and favicon. The wordmark and button use matching SVG variants immediately, avoiding a pink flash on return visits.

Tests cover first and return visits, reopening with saved browser storage, invalid and blocked storage, selection before app rendering, every palette's SVG colors, and accessibility of the page and copy dialog.

## Copy interaction

The button moves through `ready → copying → copied` on success, or `ready → copying → manual` when browser clipboard access is unavailable. Repeated activation during `copying` is ignored. Each async completion is matched to its request. The success message expires after five seconds; closing the manual-copy dialog returns focus to the button. Page navigation resets the state.

Tests cover reference geometry, all local asset requests, successful copying, failure recovery, keyboard focus, repeated activation, and accessibility at desktop and phone widths. Native clipboard permissions are checked in Chromium; the manual fallback and other checks run in Chromium and WebKit.

## Live sketch controls

Open **Sketch controls** below the theme selector to adjust the drawing tool, line weight, pressure, hand drift, paper tooth, texture size, ink color, and seed. The page and panel preview update together. The selected tool changes contour texture while preserving one pen weight; solid shadows retain wax pencil texture. Default hand drift is 1.2, paper tooth is 1.5, texture size is 3.4, and boil amount is 0.7 at 6 fps, making dry marks visible at the landing-page scale. The page artwork remains transparent. Paper and resolution options apply to PNG exports.

The color follows the theme until a custom ink color is chosen. Re-enable **Follow theme color** to restore palette tracking. Settings persist on the current browser under `podstead:sketch`. **Reset sketch** restores the defaults. Reaper recipes from Inkfield v0.1 can be loaded and exported; invalid recipes leave the current drawing intact. **Inspect texture** opens a larger preview.

The self-contained drawing engine is a local dependency in `vendor/inkfield`; its source and regeneration notes are in that package's README. No separate sketch server is needed at runtime.

Colors match the finalized artwork layers in [Paper](https://app.paper.design/file/01M8SV5JCMS32MMAHQVKNZ4B1Y/p-1-0). Illustration ink uses each frame's final fill, including direct layer overrides. `wordmarkShadow` preserves the separate logo shading in Jungle Rave, Purple Haze, Azure Cream, and Cream Heat; the button keeps `colors.shadow`.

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

The approved tight C layout with the larger robot head sits at the top left. Phones keep it beside the sink above the wordmark. Its letter shapes are JavaScript geometry, with the head silhouette always clearing the lettering behind it. The head and lettering share a final dry-ink texture pass; all live sketch settings and theme ink apply.

`src/agent-preview.ts` adds the existing three-pass boil, pointer tracking, and occasional blinks/glances. Lettering is cached by boil frame; resting head frames are reused. Reduced motion pauses the boil, tracking, and eye motion. Hidden pages suspend drawing and timers.

## Arrange drawings

Open **Arrange drawings**. Theme, sketch and positioning panels hide, leaving only **Copy for agent** and **Close** in a compact toolbar. The toolbar sits at the bottom on desktop and in the reserved top space on phones. Drag a drawing, resize with its corners, or rotate with the round handle; Shift snaps rotation to 15 degrees. Arrow keys move a focused drawing, and Shift moves ten pixels. Escape cancels the current gesture.

Copying or closing saves the arrangement in `podstead:artwork-layout` when browser storage is available. Desktop (above 760px) and mobile stay independent. **Copy for agent** includes both layouts, the theme and sketch settings; paste it into the chat to make the arrangement permanent. If clipboard access fails, a selectable dialog provides the same handoff. Closing restores the design controls and keeps the drawings in place.

The approved desktop placement is stored in `defaultLayout` in `src/layout-settings.ts`; mobile retains its independent responsive arrangement until a mobile profile is supplied. Saved browser profiles override defaults only for their own breakpoint. Positions are percentages of the landing element measured at the artwork center, width is a percentage of landing width, and rotation is degrees. Placement changes use CSS transforms and do not redraw the image pixels.

## Running water and scythe slash

The sink loops twelve authored water poses: the stream travels downward, droplets arc into the basin, and ripples spread from the impact. Its body and lettering retain the shared three-pass line boil. At the default boil speed, water loops once per second; the existing speed and pause controls also control the water.

Hover over the reaper, tap it, or focus it and press Enter/Space to swing the scythe. The gripping hand follows a wind-up, fast sweep with a dry-ink crescent and speed lines, then returns to the exact resting drawing. Repeated activation during the one-second action is ignored. The sixteen action masks are cached and rebuilt only when drawing settings change. Arrangement controls move the interaction target with the drawing.

Both effects use the current theme ink and sketch texture with transparent backgrounds. Reduced motion keeps still artwork; hiding or leaving the page cancels an active slash without replaying it on return. PNG exports remain still images.

## Social previews

`public/social/podstead-og.png` and `public/social/podstead-og.mp4` share a 1200 × 630 composition: the original wordmark and four sketches on the permanent pink palette, without the button. The silent H.264 video loops for six seconds at 30 fps, with the shared line boil, a turning and blinking robot head, and running water. The HTML includes absolute production Open Graph image/video URLs and a large-image Twitter card.

The checked-in media ships with normal builds. To regenerate it after artwork changes, install FFmpeg and the Playwright Chromium browser, then run:

```sh
npm run render:social
```

Use `npm run render:social -- --still` for just the PNG. `scripts/social/scene.ts` reuses the landing wordmark and drawing runtime; `scene.css` adapts their placement to the share-card dimensions. The renderer samples deterministic frames, checks that every sketch moves and that the loop returns to the exact first frame, then encodes the MP4 with fast-start playback and BT.709 color metadata. Rendering does not require a running development server.

## Cloudflare preview Worker

From the repository root, run `npm ci`, then `npm --prefix sites/landing ci`. Verify with `npm --prefix sites/landing run check:deploy` and publish with `npm --prefix sites/landing run deploy:preview`. Wrangler builds the page before uploading static assets to the dedicated `podstead-landing-preview` Worker; no production routes or podcast storage are used. The preview includes a no-index header. Its layout controls remain available for review. The unused trial font from the earlier local prototype is excluded from Git and Worker uploads.
