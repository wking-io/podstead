# Landing artwork playback

Install the landing dependencies and Chromium, then run `npm --prefix sites/landing run build:artwork` and `npm run bench:browser -- bench/landing-sketch.spec.ts`. The benchmark bundles the production `src/artwork-playback.ts` entry and runs it on an isolated page with no editor controls. It serves the generated image assets through local Playwright routes; request and decode work is inside the readiness measurement. It does not measure production download latency.

Each sample starts a fresh document and prepares all four drawings with the approved recipe. Assertions require successful image decoding, three reaper/cloud masks, twelve sink masks, sixteen slash masks and a ready robot. The fixed masks must use the prepared assets without runtime rendering. Twenty samples follow three warmups. Cached playback measures ten pagehide/pageshow pairs and verifies all three mask animations resume without rebuilding. Browser tests exercise asset failure and suspended completion separately; those recovery paths are not represented as fast successful loads.

The report is `test-results/benchmarks/landing-artwork.json`. Its workload differs from the previous editor-driven seed replacement benchmark; compare only matching workloads and browser environments. Browser tests additionally cover scythe replay/cancellation, pointer tracking, autonomous eyes, reduced motion and mobile placement.

The same workload also prepares the two navigation icons and their two drawn labels, each with three masks. The readiness assertions include all four navigation caches; no extra per-frame renderer runs during playback.

The footer divider adds three prepared masks. The copyright renders its current year into three cached masks at runtime, so changing years needs no rebuild. Readiness includes both footer elements; suspension/resumption checks include their frame reuse. This expanded workload uses `landing-artwork/building/drawings-navigation-footer`.
