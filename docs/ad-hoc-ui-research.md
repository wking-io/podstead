# Research: guardrails for ad hoc task UIs

Researched against primary sources on 26 November 2026. The findings below describe the original proposal and inspection. Implementation has since started: distribution now uses a typed recipe, local recovery, source checks and a deterministic browser/accessibility/visual suite. See [the implementation status and verification limits](ui-verification.md). The MCP `open_view` operation selects among seven shipped views. Local agent authoring uses the exported SDK/UI packages and coding tools; that is separate from the server accepting generated code.

The strongest next step is to reduce how many independent design and behavior decisions an agent must make. Keep Kumo as the visual foundation; put tested task patterns, bounded customization and verification above it.

## 1. Promote task patterns above individual components

**Evidence.** GOV.UK distinguishes reusable UI components from patterns that solve particular user tasks and explain contextual adaptation. Atlassian recommends progressing from existing components, to their supported customization, to composition with primitives, and only then to custom components using foundations. [GOV.UK patterns](https://design-system.service.gov.uk/patterns/), [Atlassian composition](https://atlassian.design/get-started/develop/composition)

**Podstead recommendation.** An agent should choose an edit, review, release or distribution recipe, then provide typed content and task data. The recipe should own heading structure, action placement, responsive layout, focus behavior and feedback placement. For example, an edit recipe could accept fields and a save operation rather than an arbitrary tree of `Section`, `Button` and `ReactNode` children. New custom layouts remain possible as reviewed recipe work rather than the default generation path.

A useful recipe contract includes required content, permitted slots, primary-action cardinality, supported states, applicable task contexts and an explicit escape hatch. Calling something a recipe does not enforce any of this; the contract must actually be checked or implemented by the renderer.

## 2. Convert mechanically checkable style rules into tooling

**Evidence.** Atlassian's layout primitives provide opinionated access to tokens. Its design-system lint rule detects hard-coded colors and supports checking spacing and shape domains; separate tooling flags deprecated or unsafe token usage. These tools enforce concrete syntax, not aesthetic quality. [Atlassian primitives](https://atlassian.design/foundations/spacing/primitives), [token-use rule](https://atlassian.design/components/eslint-plugin-design-system/ensure-design-token-usage/usage), [Stylelint setup](https://atlassian.design/components/stylelint-design-system/configuration-and-setup)

**Podstead recommendation.** Enforce our own Kumo-aware rules: permitted imports, active token names, shared typography roles, explicit action variants and bounded layout spacing. Avoid installing Atlassian-specific rules as though they understand Kumo automatically. Centralize exceptions such as the 16 px mobile input rule, with a reason and a regression fixture. A linter can reject an unknown token or unsupported override; it cannot determine whether a long paragraph is necessary.

## 3. Standardize recovery behavior, not just visual states

**Evidence.** Carbon distinguishes read-only from disabled form controls: read-only content remains readable and can remain focusable. Carbon also calls for errors in the form with specific recovery guidance, pending feedback and protection against repeated submissions. GOV.UK's validation summary links to affected inputs and receives keyboard focus. [Carbon form states](https://www.carbondesignsystem.com/building-blocks/core/components/form/guidelines), [Carbon forms](https://www.carbondesignsystem.com/building-blocks/core/patterns/forms), [GOV.UK error summary](https://design-system.service.gov.uk/components/error-summary/)

**Podstead recommendation.** Give each recipe explicit loading, empty, read-only, editing, saving, success, validation-error, conflict and unavailable states, where applicable. Specify the transition behavior: preserve drafts on failure; keep saved state separate from edits; bring a failed field into view; keep feedback next to the action; expose retry or reload without silently discarding work. “Has an error component” is weaker than “after save fails, the owner can find and fix the problem without losing input.” Reuse this behavior in a task controller so every new view does not reimplement it.

## 4. Make disclosure rules depend on the task

**Evidence.** GOV.UK warns against using accordions for content everyone needs to see and recommends trying well-structured visible content first. Carbon warns that accordion forms can make the scope of save actions unclear, advises against hiding form content in dialog accordions/tabs, and explicitly says its accordion-form guidance still needs further research. [GOV.UK accordion](https://design-system.service.gov.uk/components/accordion/), [Carbon longer-form guidance](https://www.carbondesignsystem.com/building-blocks/core/patterns/forms)

**Podstead recommendation.** Keep identity, current state, blockers and consequences visible. Hide optional explanation or the form for an unselected resource. The single-open-platform behavior is appropriate to the current distribution task; do not make it a universal rule for review, comparison or sequential setup. A validation failure inside a closed region should reveal that region. Label a save action so its scope is clear: one platform, one episode, or the entire task.

## 5. Require a review pattern for consequential actions

**Evidence.** GOV.UK's check-answers pattern gives users a final review and lets them change answers while retaining entered information. It calls for an action label that describes the actual transaction and for making clear that review is not completion. [GOV.UK check answers](https://design-system.service.gov.uk/patterns/check-answers/)

**Podstead recommendation.** Preserve a clear distinction between saving a draft, publishing a revision and registering a feed. A release recipe should require the frozen content summary and explicit consequence before its action. The renderer must not infer permission from a button's presence. This pattern complements the existing server authorization and pinned-release mechanisms; it does not replace them.

## 6. Track evidence and maturity in the registry

**Evidence.** USWDS distinguishes experimental, stable, use-with-caution and deprecated components. Stable status involves testing, documentation and production history, while experimental components may still need research. GOV.UK assesses both usefulness/uniqueness and usability/consistency/versatility, including representative users and different devices. [USWDS lifecycle](https://designsystem.digital.gov/components/lifecycle/), [GOV.UK contribution criteria](https://design-system.service.gov.uk/community/contribution-criteria/)

**Podstead recommendation.** Add recipe version, owner, maturity, supported hosts, tested states, known limitations and evidence links. Agents should normally choose an approved recipe and receive a clear fallback when a requested combination is unsupported. “Approved” should mean the named checks passed for the stated scope, not a promise that every composition is accessible or usable.

Do not freeze a copied checklist forever. USWDS now explicitly discourages its draft 2020 assessment worksheet because its copied component guidance is stale; it directs teams to current component guidance. [USWDS maturity model](https://designsystem.digital.gov/maturity-model/)

## 7. Use a schema-backed catalog if runtime composition becomes necessary

**Evidence.** A2UI's catalog is a shared contract for an agent and a renderer: component schemas, function signatures and instructions describe supported output. Its current documentation includes placement constraints such as allowed parents and children. The client renders registered implementations rather than receiving arbitrary executable markup or scripts. [A2UI catalogs](https://a2ui.org/concepts/catalogs/)

**Podstead recommendation.** Borrow this principle without introducing a new protocol now. Start with typed recipe interfaces for authored views. If future tasks need runtime combinations, let the agent provide a validated recipe identifier, typed content and registered action references. The renderer should own layout, styling, event wiring and state behavior. Validate at generation and again at the rendering boundary. Reject unknown properties, unsupported recipe versions and invalid slot combinations; return a useful explanation and a known supported view rather than silently hiding a required field or action.

A valid schema still cannot prove a good task flow. Placement rules need task-specific semantics, and all actions must continue through server authorization. The model must not decide an operation's permission, consequence or success state. For example, `save_distribution` can report saved owner progress; it cannot by itself prove a platform has registered the feed. Keep operation-to-label/consequence metadata and result-to-status mapping in trusted code.

## 8. Turn representative states into a repeatable verification suite

**Evidence.** Playwright supports screenshot comparisons against stored references, with stable rendering environments needed for reliable results. Its accessibility guidance shows axe checks and explicitly calls for manual assessments and user testing as well. Storybook offers state-oriented accessibility checks that can fail CI when configured as errors. [Playwright visual comparisons](https://playwright.dev/docs/test-snapshots), [Playwright accessibility testing](https://playwright.dev/docs/accessibility-testing), [Storybook accessibility testing](https://storybook.js.org/docs/writing-tests/accessibility-testing)

**Podstead recommendation.** Build deterministic fixtures for each approved recipe: useful content, empty content, loading, read-only, dirty, saving, successful save, validation failure, conflict and unavailable service, as applicable. Include long titles/URLs, missing optional data, many items and delayed requests. Use the existing Playwright setup first; a dedicated pattern gallery can supply the same fixtures without making a full new documentation platform a prerequisite.

Separate three checks:

- **Behavior:** state transitions, retained input, no duplicate writes, clear save scope, error recovery, keyboard focus and return to the agent.
- **Mechanical presentation:** labels, detected contrast violations, visible focus, touch targets, clipping, zoom/reflow, host sizing and unsupported combinations.
- **Visual regression:** approved reference screenshots with stable fonts, seeded data, fixed times and an explicit baseline-update review. Screenshots that merely get saved are evidence for inspection, not an automatic regression gate. Do not let a failing run automatically bless its new image.

Exercise every meaningful state behaviorally, then choose representative/high-risk visual combinations rather than blindly multiplying all states by every viewport and browser. The current CI installs only Chromium; add WebKit coverage for the phone-facing flows and retain a real-phone check for keyboard/viewport behavior. Playwright documents its browser support and the limits of its WebKit build relative to branded Safari. [Playwright browsers](https://playwright.dev/docs/browsers)

**Accessibility precision.** WCAG reflow guidance covers a 320 CSS px viewport for typical horizontal writing; phone-width screenshots alone do not cover text resizing, keyboard use or a virtual keyboard. The AA target-size criterion uses 24 × 24 CSS px with exceptions; our 44 px mobile target is a stricter project default. Focus should remain visible, and non-focus-taking status changes need appropriate accessible semantics. [W3C reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html), [target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html), [focus visibility](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html), [status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)

## What the current code already protects, and what remains advisory

These are source-inspection observations, not results from a new runtime audit:

| Area                | Current evidence                                                                                                                                                                                      | Next guardrail                                                                                                                             |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Runtime selection   | `open_view` selects seven known views; operation inputs are decoded and authorization runs on the server. See [operations](../src/operations.ts) and [contracts](../packages/contracts/src/index.ts). | Preserve this constraint while improving authored recipes; build a general composer only for demonstrated needs.                           |
| Recipe structure    | [Registry recipes](../packages/ui/src/registry.ts) use prose and arrays of component names.                                                                                                           | Required slots, allowed nesting, supported states and action counts should be validated interfaces.                                        |
| Action layout       | [ActionBar](../packages/ui/src/composition.tsx) accepts arbitrary React children.                                                                                                                     | A recipe can expose one optional primary-action slot and explicitly scoped secondary/utility slots. The allowed count depends on the task. |
| Feedback meaning    | `TaskStatus` always draws a check icon; the distribution copy fallback also uses it. See [composition](../packages/ui/src/composition.tsx) and [task controller](../packages/ui/src/index.tsx).       | Typed feedback intent: success, information, warning, error; icons and live-region behavior follow that intent.                            |
| Feedback placement  | Distribution error/status output is above the feed, while the active form can be far below it.                                                                                                        | Place form feedback beside its action, reveal invalid fields, and choose explicit focus behavior for summary errors.                       |
| Visual verification | [Browser tests](../test/browser/distribution-task.spec.ts) check typography/overflow/targets and save screenshots, but do not call `toHaveScreenshot`.                                                | Reviewed deterministic baselines and rendered accessibility scans.                                                                         |
| Browser coverage    | [CI](../.github/workflows/check.yml) installs Chromium; no axe package is declared in [package.json](../package.json).                                                                                | Add WebKit and state-aware accessibility scans; keep manual checks for what automation misses.                                             |
| Maturity            | The registry assigns generic state/accessibility descriptions to many different primitives.                                                                                                           | Record actual supported states and evidence per recipe, with version, owner and limitations.                                               |

## Recommended implementation order

1. **Shared task behavior and typed feedback.** Improve the distribution/edit path so success, information and errors have accurate presentation and feedback appears where the user acted. Centralize pending/retry/conflict behavior and test it through the public task interface.
2. **Validated recipe interfaces.** Turn edit/review/release/distribution patterns into constrained inputs and named slots. Keep an intentional extension path for genuinely new tasks; record why an existing recipe is inadequate.
3. **A small enforceable rule set plus fixtures.** Start with token/import rules, labels, required states, action scope and approved screenshot comparisons. Add axe and phone-relevant browser checks. Keep routine valid compositions automatic.
4. **Evidence-based catalog growth.** Version approved recipes, surface their host/state coverage to agents, and restrict automatic composition to supported combinations. An unsupported task should use a known fallback or trigger work on a new recipe.
5. **Runtime composition only when justified.** Reuse those contracts if real requests exceed the shipped views. A schema transport is not a substitute for the design and behavior work above.

Use hard failures for demonstrable invalidity: unsupported schema/version, missing required semantics, unauthorized actions or a failed regression assertion. Use review signals for density, wording, disclosure choice and unfamiliar layouts. An automated visual critic can assist that review, but a favorable score should not certify usability or silently replace accepted baselines.

These priorities are project recommendations inferred from the research, not requirements published by any one system. No source establishes a universal count of fields, sections or characters that guarantees a good interface. Keep contextual judgment and user testing alongside mechanical checks. The proposed next layers have not been implemented or deployed by this research task.
