# UI kit checks

The UI kit has no recipes or templates. Agents compose each view from the exported components for what the user asked to see. The kit ships components only, no complete screens. The checks below cover the shared components and source rules. Passing them describes the listed checks, not user research or complete accessibility certification, and a new layout does not inherit their coverage. Local coding agents author views with the exported components and SDK, using their build and preview tools and the same design review. Hosts without local authoring tools use text and tool results.

Copy follows the [task-context rule](ui-design.md#use-the-task-context-spend-fewer-words): descriptions are absent by default, labels carry the meaning, and setup help is available on demand. A view does not receive the full chat history; agents use task and session context when authoring a view, while each view keeps the minimum context needed when reopened. Copy review remains a human or agent judgment, not a character-count lint.

## Shared behavior

`useTaskAction` serializes actions and separates pending, success, information, warning, error and conflict feedback. It does not own drafts and cannot reset them. Keep one idempotency key for retries of the same draft and replace it when the draft changes. Let server records drive status badges. Opening a row never writes.

Show feedback by the action that caused it. Give invalid fields an associated error, `aria-invalid` and focus before a request is sent. Network, permission and revision failures keep the user's input. A committed save stays successful when a follow-up such as readiness or preview fails; recovery retries the follow-up without repeating the mutation. Upload attempts keep their recovery identity independently of metadata edits. Read-only text stays selectable.

## Automated checks

| Command                  | What it checks                                                                                                                                                                                                                         |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm run check`         | Types across the worker, UI kit, upload page, infra, tests and benchmarks                                                                                                                                                              |
| `pnpm run check:ui`      | Reviewed Kumo imports, explicit action variants, heading semantics, shared classes, no inline styles, actual installed CSS tokens, semantic colors and documented type sizes                                                           |
| `pnpm run test:ui-rules` | Valid compositions and known violations of the source rules                                                                                                                                                                            |
| `pnpm run test:browser`  | End-to-end flows against the local Worker, plus `ui-kit.spec.ts`: the exported components rendered at 320 px and desktop in light and dark mode, with axe scans and overflow checks. The kit spec also runs in WebKit before a release |

The source checker is a deliberately bounded lint, not a proof of arbitrary JSX safety. Foundation layout values live in `packages/ui/src/style.css`; its 16 px phone controls, 13 px technical values and 12 px step numbers are documented exceptions. New imports, tokens or role exceptions require a source change, a reason in the composition guide and a regression fixture. There are no per-view lint-disable switches. Density, wording and whether disclosure is appropriate still require visual judgment.

The local workspace has a browser rehearsal in `test/browser/workspace.spec.ts`: real local Worker data, a private save, CLI confirmation, an authored view, phone and desktop captures in light and dark mode, and axe scans.

## Scope

These checks cover the UI kit, not the landing page. For landing-only changes run its smoke suite (`pnpm test` in `sites/landing`). Browser tests start with disposable Worker storage, so fixed fixture IDs never read records from an earlier contract.

Automated axe checks cover detectable WCAG A/AA issues; they do not establish full conformance. Playwright WebKit is not a physical iPhone or branded Safari. Real-phone keyboard and viewport behavior, assistive technology and representative-user review remain manual work. Before calling an authored view complete, inspect it at 320 px, 390 px and desktop in light and dark mode.
