# Anti-slop provenance

Source: https://github.com/dmmulroy/anti-slop

Copied from the install-anti-slop skill in the local shopify-table repository, commit `058ad9830cb0e02d622b77b7f4decdf7e3d8c628`, asset tree `a7831feb0c097943ac813ddcb1367e26eef52da5`. That project's installation records upstream commit `c44ef22ca116d0ba62a3ff663a0bd13a3f3fa40b`; the original copied bytes are recorded in `UPSTREAM.sha256`, rather than assuming that upstream identity without verification.

Entry points: `index.ts` and `effect/index.ts`. Oxlint and `@oxlint/plugins` are both pinned to `1.95.0`.

Source comments have been removed without changing the executable syntax tree. The nested eslint-stylistic license and provenance are preserved. Application linting, formatting and type checks exclude this imported tooling.

Only the rules that `oxlint.config.ts` enables are kept: 6 general rules (`no-module-mocking`, `no-runtime-typeof`, `no-shape-in-symbol-names`, `no-unknown-parameters`, `require-readable-spacing`, `require-safety-comment-for-type-assertion`) and all 5 Effect rules, with the helpers they import. The Cloudflare preset supplies the other 12 general rules. Their vendored copies, the unused helpers, and the 289-example parity corpus that compared them with the preset were removed; they remain in Git history at `e4f1b5c` for comparison. `SNAPSHOT.sha256` records the current files. `UPSTREAM.sha256` still records every originally copied file, including the removed ones. The original snapshot is retained in Git history at `17c25d57b90a6ce96501b4d6a10b3def7b0eca00`.
