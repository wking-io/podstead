# Landing artwork arrangement

The arrangement workload is browser-local pointer and keyboard input. `sites/landing/test/layout.spec.ts` covers idle, active move/resize/rotate, gesture cancellation, persisted restore over permanent defaults, automatic panel hiding, copy/close persistence, clipboard cancellation on close and manual fallback using the production page. Transform updates operate on CSS properties and never rebuild Inkfield drawings. The browser run checks that drawing render counts remain fixed while moving, resizing and rotating. Test responsive arrangements at 320, 390 and 1512px; compare only matching viewport, sketch settings and motion preferences.

The landing-sketch workload now includes a fourth drawing, the cloud listener, alongside the reaper, sink and animated agent. `bench/landing-sketch.spec.ts` still measures the reaper/sink lifecycle while all four prepare on the same main thread; previous three-artwork latency measurements are not directly comparable.
