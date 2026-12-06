# Experiment: vite-plugin-cloudflare-chunks

Tried [`vite-plugin-cloudflare-chunks`](https://github.com/southpolesteve/vite-plugin-cloudflare-chunks)
(v0.4.1, commit `73450db`) on the `apps/worker` Vite build. Measured in a Linux
cloud container with Node 24.22, Vite 8.4.0 (Rolldown 1.3.4),
`@cloudflare/vite-plugin` 2.0.0-rc.9 and local `workerd` 1.20261116.1.
Startup is the plugin's cold `workerd` boot + module evaluation, median of
9–21 runs. Run-to-run noise on this machine was about ±15 ms.

## Where it applies

Only the Vite path (`cf dev`, `cf deploy`, `pnpm run dry-run`). Installed
Podstead does not use it: `scripts/build.mjs` bundles `src/index.ts` with
esbuild into `packages/installer/dist/deployment/worker.js`, and Alchemy
re-bundles that with Rolldown at `minify: "dce-only"` before upload.

## Unminified (the current Vite output)

| Strategy        | Chunks |        Raw |      Gzip | Startup |
| --------------- | -----: | ---------: | --------: | ------: |
| baseline (main) |      1 | 1878.5 KiB | 453.9 KiB |  118 ms |
| vendor-split    |      6 | 1745.8 KiB | 419.6 KiB |  133 ms |
| adaptive        |      6 | 1694.5 KiB | 403.1 KiB |  121 ms |

The 11% smaller split output is only comments: Rolldown keeps JSDoc comments
in the single-file build and drops them in split chunks. With comments
stripped from both, the split output is about 3% larger after gzip.

## Minified (`vite.minify.config.ts`)

| Strategy     | Chunks |       Raw |              Gzip | Startup | Bytes kept, no-op | Bytes kept, entry edit |
| ------------ | -----: | --------: | ----------------: | ------: | ----------------: | ---------------------: |
| baseline     |      1 | 762.8 KiB |         218.9 KiB |  106 ms |              100% |                     0% |
| vendor-split |      6 | 802.7 KiB | 238.8 KiB (+9.1%) |  109 ms |              100% |                  77.7% |
| adaptive     |      6 | 778.8 KiB | 227.8 KiB (+4.1%) |  108 ms |              100% |                    77% |

Across three interleaved rounds the adaptive split started 2–4 ms slower
than the single file every time. Build time is the same (~2.2 s for
`vite build`, under 0.3 s of it bundling). Podstead has no dynamic
`import()` routes, so the route-edit case does not apply.

## Production-path bundle (esbuild → Alchemy Rolldown)

| Alchemy minify       |        Raw |      Gzip | Startup (3 rounds) |
| -------------------- | ---------: | --------: | -----------------: |
| `"dce-only"` (today) | 1902.7 KiB | 423.8 KiB |         138–155 ms |
| `true`               | 1025.7 KiB | 293.6 KiB |         128–133 ms |

## Reproduce

```sh
cd apps/worker
rm -rf .cloudflare/chunk-report
for s in baseline adaptive vendor-split; do
  CF_CHUNKS_CASE=reference CF_CHUNKS_STRATEGY=$s CF_CHUNKS_BENCH_STARTUP=1 \
    pnpm exec vite build -c vite.minify.config.ts
done
pnpm exec cf-chunks-report
```

## Needs a live deploy

- Cold start on Cloudflare's edge, split versus single file.
- Whether a redeploy with 77% unchanged bytes actually hits Cloudflare's
  module or bytecode cache, and what that saves on first requests.
- Upload time for six modules versus one.
