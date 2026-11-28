# Vercel UI SDK evaluation for R2cast

Reviewed 26 November 2026, against upstream commit [`ce26b934e0b3bec982e055340ed9c47574030bf3`](https://github.com/vercel-labs/ui/tree/ce26b934e0b3bec982e055340ed9c47574030bf3). Core and React package manifests identify version `0.1.0-beta.18`. This is a source and documentation review, including the current R2cast working tree. It does not establish that upstream benchmarks or either project's test suites passed in this session. No SDK was installed and no runtime or deployment change was made by this evaluation.

## Recommendation

Keep R2cast's operation contracts, Kumo foundation, on-demand task views and MCP Apps delivery. Continue turning our task patterns into typed, implemented recipes. Borrow UI SDK's approach to shared interaction behavior, version-matched documentation and executable behavior checks. Evaluate individual utilities or a custom component when an actual gap justifies them.

A full replacement would address a lower layer than the composition problems that motivated our recent improvements. Adding generic page automation would also duplicate much of the access agents already have through our domain tools. The promising additional capability is collaboration on an open, unsaved task; that can be designed around our task state without replacing every control.

## What the repository actually provides

UI SDK has two related purposes:

1. **Build components from reusable behaviors.** `definePrimitive` connects state, actions and named parts. Framework adapters render those parts in React, Vue, Svelte, Solid or Web Components. Core behaviors handle concerns such as selection, keyboard navigation, focus recovery, popups and drag interactions. The repository also ships ready-made component implementations.
2. **Let agents operate those components.** An optional bridge exposes `snapshot`, `query` and `act`. Agents inspect component state and invoke actions through the component API. This avoids discovering every interaction through screenshots or repeated browser clicks.

The component parts are headless, with an optional `web.css` foundation providing tokens, default appearances and touch adaptations. That stylesheet is useful starting material; application layout and task hierarchy remain application decisions. This is a component/behavior SDK, rather than a complete runtime protocol for safely rendering arbitrary model-generated task layouts. [Core introduction](https://ui-sdk.dev/docs/core), [agent introduction](https://ui-sdk.dev/docs/agents), [styling reference](https://github.com/vercel-labs/ui/blob/ce26b934e0b3bec982e055340ed9c47574030bf3/packages/core/skills/ui-sdk/references/styles.md)

## What it genuinely solves

### Reusing difficult interaction behavior

A custom picker, timeline or board can reuse focus, keyboard and selection behavior rather than implementing every interaction itself. This is especially useful when an existing component library lacks the needed widget. Composing those behaviors still requires correct names, roles, connections and integration tests; the documentation explicitly leaves those responsibilities to the author. [Core introduction](https://ui-sdk.dev/docs/core)

For R2cast, this is more compelling for a future specialized media/marker editor than for replacing ordinary distribution fields, links and disclosures. Kumo already supplies our standard controls and declares a Base UI dependency in the installed package.

### Reducing browser automation overhead

The published benchmark compares one settings task across several libraries. In React, it reports median tool counts of 17 for Base UI with browser tools and 2 for UI SDK with its agent tools, across three runs per configuration. Crucially, UI SDK with browser tools also took 17 calls. That isolates the useful advantage: structured access to component operations.

This is evidence for that task and harness, not evidence of better visual design, greater general reliability, or an advantage over R2cast's direct domain tools. The benchmark does not include an equivalent typed application API baseline, nor did this review reproduce it. [Benchmark methods and results](https://github.com/vercel-labs/ui/blob/ce26b934e0b3bec982e055340ed9c47574030bf3/benchmarks/agent/README.md)

### Giving agents usable documentation and tests

Packages include Markdown documentation matching the installed version. That directly addresses the stale quick-reference issue we encountered with Kumo. The testing kit includes `checkPattern`, which accepts rendered DOM and checks roles, relationships, focus and keyboard behavior. Some checks intentionally exceed optional APG behavior, and the API is marked experimental in source. It can be evaluated independently as a development tool. It does not certify an entire screen's usability. [Agent authoring guide](https://ui-sdk.dev/docs/agents/build-with-an-agent), [testing guide](https://ui-sdk.dev/docs/core/testing), [checker implementation](https://github.com/vercel-labs/ui/blob/ce26b934e0b3bec982e055340ed9c47574030bf3/packages/core/src/testing/check-pattern.ts)

The repository includes browser, accessibility, virtual screen-reader, RTL, SSR, leak and interaction-count tests, with browser/framework coverage differing by suite. These are substantive engineering investments, although the existence of tests is not a claim that every combination is covered or that they passed here. [Test suite documentation](https://github.com/vercel-labs/ui/blob/ce26b934e0b3bec982e055340ed9c47574030bf3/tests/README.md)

### Supporting phone interaction beyond breakpoints

`bindViewport` and `bindAvoidKeyboard` address visual viewport changes and controls covered by an on-screen keyboard. Pointer-kind helpers distinguish touch and mouse behavior. The optional CSS also contains coarse-pointer adaptations. These are useful capabilities for a future sticky action bar or complex editor, subject to testing in our actual browser and inline hosts. Existing form layouts do not automatically need another viewport controller. [Mobile guide](https://ui-sdk.dev/docs/core/mobile), [default CSS](https://github.com/vercel-labs/ui/blob/ce26b934e0b3bec982e055340ed9c47574030bf3/packages/core/src/web.css)

## Costs and limits

| Consideration                                      | Implication for R2cast                                                                                                                                                                        |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visual composition remains ours                    | Typography hierarchy, section density, disclosure choices, content priority and action placement still need our recipes and visual review.                                                    |
| Another component foundation                       | Replacing Kumo means adapting component APIs, styling and tests. Keeping both broadly means maintaining two behavior systems. A narrowly scoped custom widget has a smaller integration cost. |
| Agent operation is tied to rendered components     | Useful for open forms; less useful for headless podcast work that already has server operations.                                                                                              |
| UI actions are not domain transactions             | A failed multi-step action leaves earlier steps applied. Application arguments, persistence and recovery remain application responsibilities.                                                 |
| Beta API surface                                   | The reviewed packages are beta, and the changelog includes continuing agent/interaction fixes. Pinning and upgrade checks would be required for adoption.                                     |
| Framework portability has limited immediate payoff | R2cast currently renders React. Five adapters are valuable for a general component library, but do not by themselves improve these task views.                                                |

The library is Apache-2.0 and its core/React packages do not require Vercel hosting or a hosted model service. Cloudflare deployment is not the reason to reject a migration. The deciding factors are overlap, benefit and integration cost. [Package manifests](https://github.com/vercel-labs/ui/tree/ce26b934e0b3bec982e055340ed9c47574030bf3/packages), [changelog](https://github.com/vercel-labs/ui/blob/ce26b934e0b3bec982e055340ed9c47574030bf3/packages/core/CHANGELOG.md)

The bridge has meaningful controls: `allow`, cancellation callbacks, hidden/secret regions and confirmation markers. However, supported actions normally run without an `allow` callback unless a confirmation mark requires one; custom method arguments need application validation. The source can infer exposed actions from method names when a custom primitive omits explicit action metadata. These are reasons to configure an explicit integration policy, not evidence that the library is inherently unsafe. R2cast's server authorization, revision checks and idempotency must remain authoritative. [Permissions](https://ui-sdk.dev/docs/agents/connect-an-agent/permissions), [custom component actions](https://ui-sdk.dev/docs/agents/connect-an-agent/your-components), [bridge implementation](https://github.com/vercel-labs/ui/blob/ce26b934e0b3bec982e055340ed9c47574030bf3/packages/core/src/page/agent/agent.ts)

WebMCP registration is optional and requires browser support for `document.modelContext`. It is a separate integration from our existing MCP Apps resource and host bridge. Its presence does not establish support inside the user's phone's ChatGPT host. [WebMCP integration](https://ui-sdk.dev/docs/agents/connect-an-agent/webmcp), [R2cast host adapter](../apps/task-ui/src/main.tsx)

## Comparison with the actual R2cast code

The local code has moved beyond the earlier research note's baseline. This assessment uses the current source, not that note as an inventory.

| Layer                | Current R2cast evidence                                                                                                                     | What UI SDK adds                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Task selection       | Seven shipped view IDs; `open_view` supplies a task resource and context                                                                    | Component construction and operation; no replacement for our task catalog |
| Appearance           | Shared Kumo styles, typography and composition guide                                                                                        | Optional default CSS and styling hooks; a different foundation            |
| Task structure       | `DistributionRecipe` owns layout and accepts typed data and named callbacks; other recipe entries remain guidance                           | Lower-level parts and behaviors, not our distribution/release patterns    |
| Feedback and actions | `useTaskAction`, scoped feedback, failure focus, typed action slots                                                                         | Component change reasons/sources and general behavior primitives          |
| Agent execution      | Typed SDK/MCP operations with server authorization, revisions and idempotency                                                               | Direct observation and manipulation of mounted component state            |
| Verification         | Current files include rule checks, negative recipe type checks, axe tests, WebKit projects and screenshot comparison fixtures/configuration | Generic pattern tests and a broad upstream behavior test matrix           |

Sources: [registry](../packages/ui/src/registry.ts), [recipes](../packages/ui/src/recipes.tsx), [composition](../packages/ui/src/composition.tsx), [task actions](../packages/ui/src/task-action.ts), [operations](../src/operations.ts), [UI rules](../scripts/check-ui.mjs), [browser guardrail tests](../test/browser/ui-guardrails.spec.ts), [visual tests](../test/visual/recipes.spec.ts), [CI](../.github/workflows/check.yml). Test definitions and maturity metadata describe intended coverage; this review did not rerun or certify those gates.

## The stronger combined approach

Use the shared-state idea at the level of the user's task:

```text
Agent chooses a supported task and supplies validated context
                         |
                 Task controller
                 /             \
       Reviewed Kumo recipe     Typed R2cast operations
                 |                         |
           Human input             Authoritative server state
```

1. **Finish the typed recipe layer.** Extend the distribution approach to edit, review and release. Recipes own hierarchy, responsive behavior, action placement and recovery. Preserve bounded options for real variation; a new task can justify a new reviewed recipe. Avoid building a general layout engine before requests require one.
2. **Make one definition drive the catalog and its evidence.** Tie recipe identity/version to its input contract, implementation, supported states, fixtures and packaged agent documentation. Check that advertised evidence exists and that docs describe the installed package. Prose rules supplement these checks.
3. **Keep domain operations directly usable by agents.** An agent can save distribution progress through `save_distribution`; it need not locate and press a UI button. A human gets the same operation through a focused view. Ordinary headless work continues without opening a page.
4. **Add draft collaboration only when needed.** If an agent should help with a currently open form, expose a narrow task snapshot and draft-patch mechanism. Distinguish unsaved values, saved revision, dirty fields, blockers and pending work. Require the expected local draft version so a delayed suggestion cannot overwrite newer typing. Saving still uses the existing server operation. This is a proposed extension, not a capability already implemented by our result handoff.
5. **Adopt a behavior utility selectively.** Trial the pattern checker, a keyboard-avoidance helper, or a custom editor component when it solves a demonstrated problem. Keep one owner for each widget's keyboard/focus behavior and preserve Kumo's visual contract.

The draft collaboration idea is informed by UI SDK's change subscriptions and staged value changes. Its documentation also makes an important distinction: observed controlled changes can be requests rather than accepted state, and restoring component values does not undo network requests. Our task context should therefore report confirmed server results separately from local proposals. [Observing changes](https://ui-sdk.dev/docs/agents/connect-an-agent/observe-changes), [history and undo](https://ui-sdk.dev/docs/agents/connect-an-agent/history-and-undo)

If model-generated task specifications eventually cross a runtime boundary, validate their schema and version before rendering and bind action identifiers through trusted code. TypeScript recipe props are useful authoring constraints, but are not runtime validation of untrusted JSON. The current fixed-view selection already avoids executing generated markup.

This recommendation preserves the user's central requirements: focused views on demand, phone usability, consistent design, no permanent admin navigation, and a clear separation between saving distribution progress and actually submitting to a podcast platform.
