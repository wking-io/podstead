# Landing setup prompt

This browser-local workload has no server or drawing-cache work. `sites/landing/test/button-copy.spec.ts` covers hover/focus, direct copying, clipboard fallback, failure/retry, request deduplication, page suspension, stale completion and five-second confirmation expiry. Rapid label changes keep at most two text layers and settle to one. Each label transition lasts 260ms and animates transforms inside a 24px overflow clip; reduced motion swaps immediately. `button-press.spec.ts` checks fixed back geometry and joined outlines independently of the label.

Run these cases in Chromium and WebKit with `npm --prefix sites/landing test -- test/button-copy.spec.ts test/button-press.spec.ts`. Inspect resting, hovered and copied labels at 320, 390 and 1512px. Clipboard permission timing is external to the animation and has no latency baseline; completion is verified by clipboard content and request identity, not a timing threshold.
