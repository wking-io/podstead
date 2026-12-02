# Podstead UI composition guide

An on-demand view should feel like one considered tool: clear context, visible state, a useful next action and only the detail needed for that action. The same rules apply when a human or an agent assembles it. A list of component names is not a layout specification.

This guide is the project policy. It is implemented by [composition primitives](../packages/ui/src/composition.tsx), [shared styles](../packages/ui/src/style.css) and the [registry](../packages/ui/src/registry.ts). `list_views` includes the rules and task recipes so connected agents receive them too.

## Use the task context; spend fewer words

An ad hoc view continues the agent conversation. Before writing copy, identify the requested action, the resource, what the user already knows from the session, and the decision still needed. Show only the missing information needed to complete that decision. Do not paste the session into the UI or invent context that was never supplied.

- **Descriptions are absent by default.** A useful task title usually needs no subtitle explaining it. Sections do not need introductions. Avoid welcome copy, benefit statements, obvious instructions and reassurance after every action.
- **Let labels and placement do the work.** A Spotify row already identifies the platform. Its fields can say “Status” and “Listening link”; local success can say “Saved.” Do not repeat the resource name in every heading and message.
- **Use everyday words.** Prefer “edit access” to a capability identifier, “Reload” to “Reload saved status”, and “Save progress” to an ambiguous submission action. Shorten without losing meaning; do not replace clear labels with unexplained icons or abbreviations.
- **Add help only for a real gap.** Helper text must resolve a likely ambiguity, explain a required format, or change the user's next action. Put it beside that control. Offer longer setup instructions through a help link or an explicitly requested guided task.
- **Say a necessary thing once, when it matters.** “Save progress” names the action; it does not need a disclaimer repeating the session's explanation that this is not a submission. Show “Reload discards your edits” only while edits exist. Add a consequence when the label and context leave it unclear, not as a permanent subtitle, footer and success message.
- **Keep independent orientation and consequences.** A view opened from a link still needs the resource, task, field labels and current state. Session context never substitutes for an error, a destructive-action consequence, the exact release being authorized, or server permission checks.

For each sentence, ask: **If this disappears, is the next decision less clear or more error-prone, given the task/session?** If not, delete it. Check for repeated meaning across the chat, title, labels, helper text and feedback. This is a taste review, not a word-count quota; automated checks cannot judge whether a sentence earns its space.

| Instead of                                                                            | Use                      |
| ------------------------------------------------------------------------------------- | ------------------------ |
| “Share your feed and track each platform’s listing” under “Distribute podcast”        | No subtitle              |
| “Choose a platform to see its setup steps and save your progress” above platform rows | No introduction          |
| “Record what you’ve completed on this platform” above a status field                  | The field label          |
| “Spotify status saved in Podstead. No submission was sent.”                           | “Saved.” beside the form |
| An always-visible setup walkthrough                                                   | “Setup help” link        |

## Typography roles

Use Kumo `Text`, including its semantic `as` prop. Never depend on browser defaults: the CSS reset removes heading weight and list styling. Text size, weight and proximity should explain what belongs together without requiring a box around everything.

| Role                   | Implementation                                                     | Size / weight              | Usage                                                      |
| ---------------------- | ------------------------------------------------------------------ | -------------------------- | ---------------------------------------------------------- |
| Task title             | `ResourceHeader`, using `Text variant="heading" size="lg" as="h1"` | 20 px / 600                | One per view; the current task                             |
| Section title          | `Section`, using `Text variant="heading" as="h2"`                  | 16 px / 600                | A meaningful group, not each field                         |
| Row / disclosure title | `DisclosureRow`                                                    | 16 px / 600                | A platform or resource the user can open                   |
| Body and labels        | `Text` / Kumo field label                                          | 14 px / 400; labels 500    | Instructions, values, controls                             |
| Secondary copy         | `Text variant="secondary"`                                         | 14 px / 400                | Supporting context, never the sole indication of a blocker |
| Inline emphasis        | `Text bold`                                                        | 14 px / 500                | A small phrase; avoid bold paragraphs                      |
| Status                 | `StatusBadge`, using Kumo `Badge`                                  | Kumo's compact badge style | Short state, next to the resource name                     |
| Technical value        | Kumo mono text or the feed input                                   | 13 px on desktop           | Copyable URLs and identifiers                              |

Use sentence case, normal tracking and explicit heading levels. No all-caps eyebrows, compressed title spacing, arbitrary display sizes, or heavy bold body copy. Resource context sits above the title. Add an explanation below it only when the title and task/session leave a necessary ambiguity. Do not turn every label into a heading.

**Phone exception:** editable/read-only form controls become 16 px at widths up to 480 px. This keeps input text readable and avoids focus zoom in mobile browsers; body copy and buttons remain 14 px. Do not disable user zoom. Compact badges and step numbers may use Kumo's smaller styles, but instructions must not.

## Spacing and surfaces

Use the shared spacing roles, not individual margins selected by eye:

| Relationship                                         | Gap   |
| ---------------------------------------------------- | ----- |
| Title and its description, label and related summary | 4 px  |
| Adjacent controls or icon and text                   | 8 px  |
| Form fields and component groups                     | 16 px |
| Independent sections                                 | 24 px |

The content column is at most 760 px wide. Page gutters are 24 px on desktop and 16 px on phones. Panel padding is 24 px on desktop and 16 px on phones. Let long content wrap; every flex/grid text column must be allowed to shrink. Inputs may scroll their value internally, but must retain an accessible full value and a copy action for long addresses.

Use `LayerCard` for one meaningful surface. Within that surface, use rows, grouping and hairline dividers. Do not nest cards or add a shadow and border to every section. A simple form often needs only `Section`; it does not automatically need a card. Keep component radius, rings and shadows provided by Kumo.

Use semantic tokens for canvas, base surface, text, subtle text, line, success and error. CSS must use the actual installed variable names: text uses `--text-color-kumo-*`, surfaces use `--color-kumo-*`. No hard-coded white backgrounds, gray labels or red error blocks. Let Kumo handle light/dark mode; verify both.

## Choose elements by purpose

| Need                       | Use                                         | Composition rule                                                             |
| -------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------- |
| Context and task           | `ResourceHeader`                            | Resource name and task title; no description by default                      |
| Related fields             | `Section` + Kumo `Input` / `Textarea`       | Persistent labels, consistent field gap; helpers explain a decision          |
| Simple mobile choice       | Native `select` with shared control styling | A deliberate native-picker exception; match labels, focus, height and colors |
| Continuous artwork setting | Shared `RangeField` with native range input | Persistent label, numeric output, keyboard arrows and 44px input hit area    |
| Primary decision           | `Button variant="primary"`                  | One visible primary action in the active task; name the outcome              |
| Supporting action          | `Button variant="secondary"`                | Copy, open a secondary workflow, or prepare a later action                   |
| Utility                    | `Button variant="ghost"`                    | Refresh or reload; visually subordinate to save                              |
| Navigation                 | Kumo `LinkButton`                           | Real link semantics; inline hosts use the supplied `openLink` callback       |
| Short state                | `StatusBadge`                               | Neutral for pending/unsubmitted, semantic tone for success or attention      |
| Problem requiring action   | Kumo `Banner` / `ErrorState`                | State what happened and how to recover; keep it close to the task            |
| Feedback after an action   | `TaskStatus`                                | One live region; empty feedback takes no space                               |
| Optional detail            | Kumo `Collapsible` / `DisclosureRow`        | A useful summary and explicit expanded state; keyboard-operable trigger      |

Do not make every link a prominent button. Do not color a platform's untouched status as an error. Decorative icons use `aria-hidden`; icon-only controls require a name. Use Kumo's Phosphor family with consistent sizing and align icons to the first text line. Badges contain state, not instructions. A successful save belongs in local feedback, not a permanent banner repeated four times.

## Start from a task recipe

Choose a recipe before choosing components. State the user's decision, the data required for that decision, the primary action, and the detail that can wait.

**Edit:** context → grouped fields → save feedback → save and supporting action. Preserve entered data on failure and edits made while saving. A committed save stays successful if readiness, preview or host delivery fails; show a warning and retry only the failed follow-up. Keep upload recovery separate from metadata edits and preserve the specific conflict message. Do not scatter several equally prominent save buttons across one form.

**Review:** context → playback and working/live state → editable notes or markers → optional revision details. Put the media and the decision before internal metadata.

**Release:** context → exact frozen content → readiness/blockers → publish or schedule action. Visual emphasis does not change authorization; expanding a panel must never publish anything.

**Distribution:** use the typed `DistributionRecipe`. It owns feed and copy action → compact readiness summary → platform rows → one expanded progress form. Successful checks stay collapsed initially; new blockers open the checks. All platforms and their saved states are visible before expanding. The selected row has platform/setup-help links and labeled fields; it does not repeat a tutorial. Failed checks explain the problem; passed checks need only their label and state. A submitted/listed badge describes saved state, not unsaved form input. Single-open disclosure is specific to this task, not a rule for comparison or review views.

```tsx
<DistributionRecipe slug={slug} state={distributionState} />
```

Spacing is supplied by the shared composition classes; a recipe example is structural, not permission to invent new component padding. Keep draft state above collapsible rows. Switching rows preserves drafts and marks unsaved progress. Opening, closing and inspecting must be free of write side effects. Saving progress and registering with a platform remain different actions.

**Artwork editing (standalone):** context → live preview and download → presets and labeled range controls → optional type, color and export details. The PODSTEAD tool in `sites/podstead` uses this composition; it is not registered as an API task or MCP App. `ResourceHeader.application` allows a standalone tool to identify itself while preserving Podstead as the default. Canvas artwork may use the user's colors and transforms; interface colors and typography still follow Kumo. Native color and file controls serve artwork color choice and browser-local font loading. The Site carries a generated copy of the shared foundation so its published source is self-contained; edit `packages/ui/src` and run the Site's `sync:ui` script to refresh it. `list_views` records the standalone scope and evidence separately from shipped task views.

The ready recipe state requires its report, drafts and named actions; it accepts no arbitrary child markup. `TaskActions` owns one optional primary action and up to two supporting actions. Use typed feedback with explicit success/information/warning intent. Failed platform actions reopen their row and focus the nearby recovery message; field errors focus and describe the affected input. Success must not steal focus. Read-only text remains selectable. See [the implemented checks and remaining limits](ui-verification.md).

## Mobile and visual acceptance

The first screen should answer: Which podcast is this? What task am I doing? What is its state? Where do I act next? A page thousands of pixels tall before the user can choose a platform fails this test even if it has no horizontal overflow.

Use one column on phones, 44 px minimum touch targets and visible keyboard focus. Do not squeeze desktop field rows into a narrow viewport. Keep long labels, errors, URLs and status text readable. Respect reduced motion. Keep errors visible and drafts intact when a request fails. Disclosure controls should continue to work during a save; network mutation buttons should not repeat requests.

Before calling a view complete, inspect actual browser renders at 320 px, 390 px and desktop, in light and dark mode. Inspect collapsed and expanded states, long content, a blocker/error and a keyboard-focused control. Check the first viewport as well as the entire page. Test the same components inside the inline host. When shared styles change, inspect a sibling task to catch regressions. Interaction tests and no-overflow assertions support this review; they cannot replace it.

Review copy in the context of the agent request, not as an isolated landing page. Remove explanations that the task, labels or conversation already supply. Keep enough visible context for a reopened link without recreating the conversation.

## Sources and maintenance

The baseline follows Cloudflare's [Kumo design guidance](https://kumo-ui.com/skill/), [Text API](https://kumo-ui.com/components/text/), [semantic colors](https://kumo-ui.com/colors/), [LayerCard](https://kumo-ui.com/components/layer-card/) and [Collapsible](https://kumo-ui.com/components/collapsible/). The pinned package is 2.19.1. Use its actual TypeScript declarations to settle API details: the bundled quick-reference file includes some older examples, such as deprecated Surface and heading variants.

The mobile input exception, page width, spacing roles, task recipes and default disclosure behavior are Podstead decisions. Update the guide, shared components and registry together when they change. Prefer improving a shared recipe over adding another special-case stylesheet.
