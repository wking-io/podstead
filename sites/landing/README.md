# Podstead landing page

A standalone Vite + TypeScript landing page. Designs: the [Podstead landing](https://www.figma.com/design/cdJi2li2HLuLc5HybDfHpM) Figma file (`Landing / Desktop 1512×982`, node 3:12; `Landing / Mobile 390×844`, node 3:214) and the finalized artwork colors in [Paper](https://app.paper.design/file/01M8SV5JCMS32MMAHQVKNZ4B1Y/p-1-0).

Requires Node.js 24.22.0+ LTS or 26.12.0+.

```sh
cd sites/landing
npm ci
npx playwright install chromium
npm run dev
```

Preview: http://127.0.0.1:5180

## Verification

For an ordinary landing-page change, build once and run the essential smoke checks:

```sh
npm run build
npm test
```

Phone and desktop visual review still matters for artwork quality. Run additional checks only for the code being changed:

| Change                                    | Additional check                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------- |
| Copy-button or other interaction behavior | `npm run test:all -- test/button-copy.spec.ts` (or the affected spec)                 |
| Frame loading or playback                 | `npm run test:all -- test/prepared-artwork.spec.ts` and `npm run test:production`     |
| Drawing geometry                          | `npm run test:artwork`                                                                |
| Animation hot paths or lifecycle          | The affected browser spec and `bench/landing-sketch.spec.ts` from the repository root |

If the development server is already running, use `LANDING_BASE_URL=http://127.0.0.1:5180 npm run test:all -- test/<name>.spec.ts`. Do not rebuild while browser tests are running. `test:production` reuses the existing build.

Do not run the root task-app visual suite, Worker tests or performance benchmarks for landing copy, color, spacing or stroke-weight edits. Reuse passing checks until a relevant change needs another run.

## Assets

The 2D contexts of the robot, its intermediate layers, pixel texture and resting-frame snapshots request `willReadFrequently`; without it Linux WebKit stalls for seconds in `drawImage`. Keep the hint consistent across source and destination contexts.

Regenerate the Space Grotesk subset with fontTools and Brotli:

```sh
pyftsubset public/fonts/SpaceGrotesk-Bold.ttf --unicodes="U+0020-007E,U+00A0,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026" --layout-features='*' --legacy-kern --hinting-tables='*' --drop-tables= --name-IDs='*' --notdef-outline --glyph-names --flavor=woff2 --output-file=public/fonts/SpaceGrotesk-Bold-latin.woff2
```

Regenerate the social preview after artwork changes with FFmpeg and Playwright Chromium installed: `npm run render:social`, or `npm run render:social -- --still` for just the PNG.

## Cloudflare preview Worker

From the repository root, run `npm ci`, then `npm --prefix sites/landing ci`. Verify with `npm --prefix sites/landing run check:deploy` and publish with `npm --prefix sites/landing run deploy:preview` to the dedicated `podstead-landing-preview` Worker. Authenticate with `npx cf auth login` from this directory.
