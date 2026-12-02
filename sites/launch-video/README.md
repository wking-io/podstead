# Podstead launch video

An 18-second Remotion film built from Podstead's actual landing-page illustration runtime, original theme, local font, and layered wordmark.

## Preview and render

Use Node 24.22 or a newer version supported by the main repository.

```sh
cd sites/launch-video
npm ci
npm run dev
```

Remotion Studio opens at http://localhost:3190. Select **PodsteadLaunch** for 1920 × 1080 or **PodsteadLaunchVertical** for 1080 × 1920. Both run at 30 fps.

```sh
npm run check
npm run render
npm run render:vertical
```

The landscape render is written to `out/podstead-launch.mp4`; the vertical render to `out/podstead-launch-vertical.mp4`. Output is H.264 with stereo AAC audio. Set the composition's `audio` prop to `false` for a silent version, or pass `--props='{"audio":false}'` to the render command.

## Edit the film

- `src/scenes.tsx` contains the six scenes, exact copy, layout, and frame ranges.
- `src/illustration.tsx` calls the landing page's JavaScript drawing engine directly. Line boil is sampled at 6 fps; larger motion runs at 30 fps.
- `src/graphics.tsx` contains display lettering, drawn accents, and individual wordmark letter animation.
- `src/design.ts` contains the original theme palette and animation timing helpers.
- `scripts/soundtrack.mjs` synthesizes the original bass, percussion, impacts, slash, and closing chord. No downloaded music or sound effects are used.
- `scripts/prepare-assets.mjs` refreshes the local font and original-theme SVG layers from `sites/landing`. It reads wordmark placement from the landing source and validates that all sixteen layers are present.

The illustration engine is a local file dependency on `sites/landing/vendor/inkfield`. Existing artwork, drawing texture, and source geometry stay shared with the website. This project does not modify the landing page.

## Storyboard

| Time | Picture and motion | Copy |
| --- | --- | --- |
| 0–3 s | Reaper swings; one outlined slash cuts the hosting bill into two moving pieces. | Slash your podcast hosting bill |
| 3–5.5 s | A hard yellow cut and oversized type impact. A drawn underline writes on. | to nothing, |
| 5.5–9.5 s | Type enters on opposing tracks; the headphone cloud rocks gently. | and have full control over your content. |
| 9.5–12 s | Robot rotates in perspective with animated eyes. | The agent-first podcast platform |
| 12–15 s | Sink water runs; a liquid wipe carries the next cut. | built to be self-hosted on Cloudflare. |
| 15–18 s | Actual wordmark arrives letter by letter; the illustration cast surrounds it. | Podstead |

`npm run stills` renders review frames into `out/stills/PodsteadLaunch`. Add `-- --vertical` to review the portrait composition. These previews do not replace checking the full rendered film.

Generated assets, dependencies, audio, and rendered output are ignored by Git and can be recreated with the commands above.
