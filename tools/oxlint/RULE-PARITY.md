# Anti-slop rule parity

`rule-parity.json` contains the 289 accepted/rejected code examples for the twelve rules inherited through `@cloudflare/oxlint-config@0.2.0` and `@nkzw/oxlint-config@4.1.0`. Extracted from Dillon Mulroy’s upstream tests at commit `13909c9e07590f5a85d93c62712259fe14a883f7`, the revision credited by the published quality plugin.

Source: https://github.com/dmmulroy/anti-slop/tree/13909c9e07590f5a85d93c62712259fe14a883f7/src/rules

`test/lint-policy.test.mjs` runs every example against both our unchanged vendored rules and the published replacements, requires rejected examples to produce findings and accepted examples to remain clean, then compares finding counts. This verifies the recorded corpus, not equivalence for every possible program. The remaining six general rules and five Effect rules still use the vendored implementation.

Examples are copyright (c) 2026 Dillon Mulroy, used under the MIT license below.

MIT License

Copyright (c) 2026 Dillon Mulroy

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

The migration also preserves the native policy. `native-policy.json` records all 136 native rules resolved from the previous configuration by pinned Oxlint 1.95.0, including severity and configured options. The preset omitted 22 of those checks and disabled another 15 in TypeScript files; `oxlint.config.ts` explicitly restores them. The policy test resolves the current configuration and verifies this baseline for JavaScript, TypeScript, JSX, and their module/test variants. Newly supplied Cloudflare checks remain enabled alongside it.
