# Podstead

Open-source podcast hosting that runs in the owner's Cloudflare account. Domain terms are in `CONTEXT.md`.

## Checks

- CI is `.github/workflows/check.yml` and `website.yml`. Run the steps your change touches; lint, formatting, comments, Kumo source rules and doc references are enforced there.
- Fix findings with `npm run lint:fix` and `npm run format`. Never suppress a finding or loosen `oxlint.config.ts`.

## Task views

- Read `docs/ui-design.md` and `docs/ui-verification.md` first. Build from `packages/ui/src/composition.tsx` and the recipes in `packages/ui/src/registry.ts`; change the shared rule before adding an override. Keep the registry guidance that `list_views` returns, the implementation and the guide in sync.
- One focused task per view, as a continuation of the requesting agent's session. No permanent admin navigation and no helper text by default.
- A passing test is not visual acceptance. Inspect changed views at 320 px, 390 px and desktop, in light and dark mode. Update screenshot references only after inspecting the diff.
- Landing-page changes follow `sites/landing/README.md#verification`.

## Effect

- Use Effect v4 for non-UI workflows, errors, concurrency, I/O, subprocesses and resource lifetimes. Run Effects only at process, framework, protocol or test boundaries; rendering, animation and pure calculations stay native.
- Validate external and persisted data at the boundary. Acquire resources in scopes and verify cleanup on failure and interruption.

## Workflow state

- Multi-step workflows are named states with state-specific data and explicit events. Derive busy and error indicators from the state. Transition owners are listed in `docs/state-machines.md`.
- Match async completions to their request identity. Terminal states never reopen.
- Persist recovery information before irreversible effects.
- Stored records are never rewritten. Renaming, reshaping or removing a stored field needs an ordered upgrade step at the storage boundary (`apps/worker/storage/stored-show.ts`) and a test for it. API inputs stay strict.
- Never accept a faster benchmark result caused by skipped work.
