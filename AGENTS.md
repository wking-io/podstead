# Podstead interface work

Before creating or changing task views, read [the UI composition guide](docs/ui-design.md). Apply it to both standalone and inline MCP Apps delivery. User instructions take precedence.

- Build from the shared components in `packages/ui/src/composition.tsx` and the recipes in `packages/ui/src/registry.ts`. Change the shared rule before adding a one-off override.
- Use the installed Kumo declarations for component APIs. The bundled AI quick reference can lag behind them. The current package uses `Text variant="heading"`, with explicit semantic heading levels.
- Follow the documented typography, spacing, color, surface, disclosure and action rules. Use Kumo primitives for their actual purpose; including a few Kumo inputs is not sufficient design work.
- Keep one focused task per view. Do not introduce permanent admin navigation.
- Treat an ad hoc view as a continuation of the requesting agent task/session. Use that context to remove repeated explanations. Descriptions and helper text are absent by default; keep only identity, labels, state, necessary decisions and action consequences. Use plain language and offer detailed help on demand. Apply the copy review in the UI guide.
- A passing interaction test is not visual acceptance. Render and inspect the changed view at 320 px, 390 px and a desktop width, including dark mode. Inspect a representative sibling when changing shared styles. Resolve hierarchy, spacing, clipping, focus and empty/error-state problems before delivery.
- For shared UI changes run build, type checks and the browser suite. For registry contract changes also run the Worker tests. Keep the public package usable without a Tailwind build in the consuming app.
- For task views and shared task UI, run `npm run check:ui` and the affected `npm run test:visual` cases. Run the full visual suite only when shared task styles change. These checks do not cover the independent landing page. Follow [the verification workflow](docs/ui-verification.md); never automatically bless a failing image by updating references without inspecting it.
- Use `DistributionRecipe` and `TaskActions` for distribution composition. Record new recipe scope, maturity and evidence in the registry; do not label advisory recipes as tested implementations.

`list_views` exposes the same composition guidance and recipes to connected agents. Keep that guidance, the implementation and the guide in sync. The distribution view is the reference for summary-first, progressively disclosed tasks.

## Landing-page verification

- For changes confined to `sites/landing`, run its build once and `npm --prefix sites/landing test`: five Chromium smoke checks against that production build. Inspect the changed appearance at phone and desktop sizes. Do not run root task-UI tests, Worker suites or benchmarks for landing copy, color, spacing or stroke-weight changes.
- Add only the affected spec through `npm --prefix sites/landing run test:all -- test/<name>.spec.ts` when changing interaction or animation behavior. Use `LANDING_BASE_URL=http://127.0.0.1:5180` to reuse an already-running landing dev server. Keep build commands and browser checks sequential so HMR cannot reload tests.
- Changes to frame preparation, renderer geometry or playback lifecycle additionally need the relevant artwork tests, `test:production`, or affected benchmark. The full browser matrix is opt-in through `test:all`, not the default for a visual tweak. See [landing verification](sites/landing/README.md#verification).
- Reuse passing results until a new edit affects them. Do not rerun unrelated suites or create tests that merely restate styling constants.

## Effect architecture

- Use Effect v4 for non-UI application workflows, errors, concurrency, retries, filesystem/network access, subprocesses, and resource lifetimes. UI rendering and animation use their native APIs. Pure domain calculations remain ordinary TypeScript.
- Compose Effects internally and run them only at process, framework, protocol, or test boundaries. Adapt native APIs at the integration boundary; do not wrap entire Promise workflows as a substitute for Effect composition.
- Use Effect Schema for owned data contracts and validation. Keep native third-party interfaces only where required by their integration contracts.
- Acquire resources in scopes, propagate cancellation, and verify cleanup on failure and interruption.

## Code quality

- Run `npm run lint` before delivery. The Cloudflare preset, six retained anti-slop rules and five Effect rules are enforced as errors; do not suppress findings or loosen the configuration.
- Keep the rule-parity test passing when updating the twelve anti-slop rules supplied by the preset. Preserve strict test typing and the complexity limit.
- Validate external and persisted data at the boundary. Preserve inferred domain types and express checked invariants in types and validation instead of assertions.
- Keep code free of comments, including JSDoc and suppression directives. Use clear names, explicit types and focused functions; put broader explanations in documentation.
- Split complex functions by responsibility. Avoid wrappers, generic frameworks, and extra configuration that only move complexity elsewhere.
- After `npm run lint:fix`, run `npm run format` and lint again. A second fix/format pass must leave files unchanged.

## Workflow state

- Represent multi-step workflows with named states, state-specific data and explicit transition events. Derive busy/loading/error indicators from the state; do not maintain parallel lifecycle booleans.
- Keep transition policy in the owning module. Use the existing domain machines before adding another abstraction or dependency.
- Match async completions to their request or operation identity. A superseded completion must not change current state, and terminal states must not reopen implicitly.
- Persist recovery information before irreversible effects. Validate correlated state fields when loading stored records against the current schema.
- Stored records (working documents, revisions, released manifests and backup rows) are upgraded to the current shape when read, then validated. Never rewrite stored history. When a change renames, reshapes or removes a stored field, add an ordered upgrade step at the storage boundary (show documents: `apps/worker/storage/stored-show.ts`) with a test for that step; a new field with a decoding default needs no step. API inputs stay strict and never accept old shapes from callers.
- Update [the state-machine map](docs/state-machines.md) and test forbidden transitions, replay and interruption recovery when changing a workflow.

## Performance benchmarks

- Keep the state benchmark catalog in `bench/` aligned with the [state-machine map](docs/state-machines.md). New lifecycle states need a measured transition or a documented browser/workflow case.
- Run `npm run check:bench` and the affected benchmark suites when changing state transitions or hot paths. Keep expected-outcome assertions; never accept a faster result caused by skipped work.
- Use [the benchmark workflow](docs/performance.md) for measurements and comparisons. Keep network simulations, local Worker timings and browser timings separate. Compare baselines only on matching environments; do not automatically replace a baseline to clear a regression.
