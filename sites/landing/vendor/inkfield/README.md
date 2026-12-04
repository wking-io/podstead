# Website illustration runtime

The drawing source used by the Podstead landing page. This contains the robot, reaper, sink, cloud, their lettering, and the rendering and motion helpers they use. The standalone Inkfield editor, calibration workbench, example scenes, reference images, and study/export scripts are not part of Podstead.

The landing page and artwork generator import `src/landing/index.js` directly. `index.d.ts` defines the website-facing API.

From the repository root:

```sh
npm --prefix sites/landing run build:artwork
npm --prefix sites/landing run test:artwork
npm --prefix sites/landing run build
```

No separate tool checkout or server is required. The package is private and is not a Podstead distribution package.

The retained tests cover geometry, deterministic stroke rendering, line boil, robot eyes, and landing-page motion. Browser coverage lives in `sites/landing/test/`.
