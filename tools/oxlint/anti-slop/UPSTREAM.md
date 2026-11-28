# Anti-slop provenance

Source: https://github.com/dmmulroy/anti-slop

Copied from the install-anti-slop skill in the local shopify-table repository, commit `058ad9830cb0e02d622b77b7f4decdf7e3d8c628`, asset tree `a7831feb0c097943ac813ddcb1367e26eef52da5`. That project's installation records upstream commit `c44ef22ca116d0ba62a3ff663a0bd13a3f3fa40b`; the exact copied bytes are recorded in `SNAPSHOT.sha256`, rather than assuming that upstream identity without verification.

Entry points: `index.ts` and `effect/index.ts`. Oxlint and `@oxlint/plugins` are both pinned to `1.95.0`.

No plugin implementation changes. The nested eslint-stylistic license and provenance are preserved. Application linting, formatting and type checks exclude this imported tooling. All 18 general rules, all 5 Effect rules and the native accumulating-spread companion are enabled as errors.
