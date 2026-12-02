# Landing sketch playback

`landing-sketch.spec.ts` measures the production sketch controller and vendored Inkfield renderer in Chromium. Run `npm run bench:browser -- bench/landing-sketch.spec.ts`. The local benchmark server supplies an isolated page; no running landing-page development server is required.

| Cache state | Browser case                                                                                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `empty`     | Mount all four illustrations and require water playback and scythe readiness before measurement.                                                                          |
| `building`  | Change the seed and require three reaper masks, twelve water masks, three cloud masks, and sixteen scythe action masks. Collect twenty samples after three warmups.       |
| `ready`     | Stop and restart idle playback ten times per sample. Require playback to resume without rebuilding idle masks.                                                            |
| `playing`   | The illustration-motion browser suite checks one-shot hover/keyboard replay, ignored concurrent triggers, action cancellation, stale completions and return to idle boil. |

Preparation includes Agent First on the same main thread. Compare only against this four-artwork workload, including scythe preparation; earlier two/three-artwork timings are not equivalent. Cached playback reports a batch average per control change. The `landing-sketch-v1` report is written to `test-results/benchmarks/landing-sketch.json`; there is no baseline for this expanded workload.

`sites/landing/test/boil.spec.ts` verifies distinct looping masks, synchronized previews, cached speed changes, reduced motion, page suspension, persisted settings and superseding edits in Chromium and WebKit. `illustration-motion.spec.ts` covers the scythe lifecycle and mobile interaction target. Inkfield's `tests/landing-motion.test.js` checks deterministic looping water, unchanged body/text geometry, weapon bounds and exact return to rest. Agent motion cases remain in `sites/landing/test/agent.spec.ts`.
