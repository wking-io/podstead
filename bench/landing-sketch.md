# Landing artwork playback

Run `npm run bench:browser -- bench/landing-sketch.spec.ts`. The benchmark bundles the production `src/artwork-playback.ts` entry and runs it on an isolated page with no editor controls.

Each sample starts a fresh document and prepares all four drawings with the approved recipe. Assertions require three reaper/cloud masks, twelve sink masks, sixteen slash masks and a ready robot. Twenty samples follow three warmups. Cached playback measures ten pagehide/pageshow pairs and verifies all three mask animations resume without rebuilding.

The report is `test-results/benchmarks/landing-artwork.json`. Its workload differs from the previous editor-driven seed replacement benchmark; compare only matching workloads and browser environments. Browser tests additionally cover scythe replay/cancellation, pointer tracking, autonomous eyes, reduced motion and mobile placement.
