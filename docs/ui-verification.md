# Task UI guardrails

Distribution is the first implemented typed recipe. Its public `DistributionRecipeProps` accepts a loading, unavailable or ready state; the ready state requires the report, drafts and named callbacks. It accepts no child markup or style overrides. The recipe owns the title, section order, feed surface, single open platform and local action feedback. `TaskActions` allows one primary action and up to two secondary/utility actions. Type checks include intentionally invalid compositions in `test/ui/recipe-types.ts`.

The other shipped views remain supported through `TaskView`. Their edit/review/release recipes are marked **guidance**, not tested typed layouts. The distribution recipe is marked **tested**, with version, maintainer, hosts, states, evidence paths and limitations in `list_views`. That label describes the listed checks; it is not a claim of user research or complete accessibility certification. Unknown tasks should use text/tool results while a new recipe is implemented and reviewed.

Copy follows the [task-context rule](ui-design.md#use-the-task-context-spend-fewer-words): descriptions are absent by default, labels carry the meaning, and setup help is available on demand. Distribution applies this baseline in both delivery modes. The view does not receive the full chat history; agents use task/session context when choosing or authoring a view, while the shipped recipe keeps the minimum context needed when reopened. Copy review remains a human/agent judgment, not a character-count lint.

## Shared behavior

The standalone PODSTEAD artwork editor in `sites/podstead` has its own browser and reviewed screenshot suite (`npm test` in that directory). It covers the generated shared foundation, native range controls, source loading, local font loading, original/effect comparison, PNG export dimensions/transparency, and light/dark layouts at 320/390/1280 px. Its `type-effects` recipe is recorded separately in `list_views` because it is not an API task or an inline host implementation. Source guardrails also scan its application code. Refresh its generated foundation with `npm run sync:ui` after shared changes.

`useTaskAction` serializes actions and separates pending, success, information, warning, error and conflict feedback. It does not own drafts and cannot reset them. The distribution controller retains an idempotency key for retries of the same draft and replaces it when the draft changes. Server records drive status badges. Opening a row never writes.

Feedback appears by the action that caused it. A failed platform save reopens that row and focuses its recovery message. Invalid or missing listening links receive an associated error, `aria-invalid` and focus before a request is sent. Network, permission and revision failures retain input. Reload is an explicit replacement of that platform’s draft, with its consequence beside the button. Read-only text remains selectable; controls without a read-only mode, such as native selects, remain disabled.

A committed save and failed return to the inline host produce a warning that the save succeeded. Copy fallback instructions are informational, not success. The inline transport preserves structured error codes; recovery does not guess a conflict from words in an error message. Automatic directory registration remains outside this recipe.

## Automated checks

| Command                 | What it checks                                                                                                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`         | Public recipe types, including rejected states, extra markup and action counts                                                                                                                                                                                          |
| `npm run check:ui`      | Reviewed Kumo imports, explicit action variants, heading semantics, shared classes, no inline styles, actual installed CSS tokens, semantic colors and documented type sizes                                                                                            |
| `npm run test:ui-rules` | Valid compositions and known violations of the source rules                                                                                                                                                                                                             |
| `npm run test:browser`  | Existing end-to-end flows plus deterministic distribution states, duplicate clicks, retry keys, preserved drafts, local focus, permissions, inline handoff failure, axe scans, text resizing and phone targets; distribution/guardrail tests run in Chromium and WebKit |
| `npm run test:visual`   | Pixel comparisons against reviewed macOS Chromium references; changes and missing references fail                                                                                                                                                                       |

Fixtures route local task API calls and run the built application. They do not ship a fixture gallery or contact podcast providers. Existing integration tests additionally exercise the real local Worker. The stylesheet remains usable by external consumers without their own Tailwind compilation.

The source checker is a deliberately bounded lint, not a proof of arbitrary JSX safety. Foundation layout values live in `packages/ui/src/style.css`; its 16 px phone controls, 13 px technical values and 12 px step numbers are documented exceptions. New imports, tokens, role exceptions or recipes require a source change, a reason in the composition guide and an appropriate regression fixture. There are no per-view lint-disable switches. Density, wording and whether disclosure is appropriate still require visual judgment.

## Reviewing visual changes

References use pinned Playwright, a pinned Inter **test font**, seeded data, fixed timestamps, UTC, en-US and reduced motion. Production keeps Kumo’s system font. Compare production-font renders too when changing typography. The suite covers distribution at 320/390/1280 px in light/dark, expanded blockers, read-only, conflicts and unavailable service, plus the show-setup sibling. CI runs behavior/axe on Linux and screenshot comparisons on macOS. References were initially reviewed on macOS 26 ARM64; the first hosted macOS run may expose rasterization differences. Review those differences explicitly rather than increasing tolerances to hide layout changes.

Run `npm run test:visual:update` only after inspecting the intended change. Inspect every changed reference, then run ordinary `npm run test:visual` to confirm it is stable. Include the relevant code, explanation and references in the same review. CI never updates baselines automatically. The 0.2% differing-pixel allowance accommodates small rasterization noise, not wholesale layout changes.

Automated axe checks cover detectable WCAG A/AA issues; they do not establish full conformance. Playwright WebKit is not a physical iPhone or branded Safari. Real-phone keyboard/viewport behavior, assistive technology and representative-user review remain manual acceptance work. No automated score approves a new layout by itself.
