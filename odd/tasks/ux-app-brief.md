# Brief: bring one area of the application to its new mockup

The mockups in `docs/design/mockups/` were redrawn on 2026-12-23 to be simpler. The shell of the application (side bar, status bar, *For you*, Ctrl+K) follows them already. You bring **one area** of the renderer (`packages/workbench-app/src/renderer`) to its mockup, in function and in look.

## Read first
`CLAUDE.md`; `docs/decisions/0075-*.md` and `0076-*.md`; `docs/design/ux-review-2026-12-23.md` (the rules, and the table of your area); the mockups of your area with their CSS and scripts, and the list of `#states` at the top of each; `shell/`, `ui/` and `i18n/` in the renderer, for how the new code is written.

## Rules
1. Every region, control, name, state, key and menu of the mockup that something in the server or the renderer can serve is built, with the mockup's markup, classes and words. Reuse and extract; one component for each kind of thing. Delete the code, styles and tests of what the new page replaces.
2. **What no method serves is not drawn** (ADR-0075 decision 1). List it in `tests/ui/parity-allowlist.json` as `missing`, with the record that decides it (`adr` is `docs/decisions/NNNN-….md#heading-anchor`) and a reason that starts with `Not built:`. A small gap (an existing read or a simple method away) is built, with its server test, and not listed.
3. What works today must keep working: relocate, never remove, above all what a Jupyter user relies on. If the mockup has no place for something that works, keep it where the mockup's *…* or right-click menu is, and report it.
   Before you start, list every function of the page as it is built now, and in your report say where each one is in the new page. Simpler means folded, never gone: an expert must still find it (owner, 2026-12-23, when Discover had lost its search built by hand).
4. No invented regions, controls or words. If the mockup cannot be followed, choose the reading nearest to the records and report it. Mockups are not edited, except for a plain mistake in them, which you report with the exact change.
5. Every sentence a person sees in the files you touch goes through Lingui: `useLingui` / `Trans` from `@lingui/react/macro`, `msg` / `plural` from `@lingui/core/macro`. Files that unit tests load without Vite use `@lingui/core/runtime-macro` (variables as `${{ name }}`) with `i18n` from `i18n/language.ts`. What a person or a source wrote, and stored values, are not translated. Then `pnpm --filter @kinquiria/workbench-app i18n:extract` and write the Spanish in `src/renderer/i18n/locales/es.po`: short, natural, informal *tú*; keep the words already chosen there (Library Biblioteca, Claims Afirmaciones, Analysis Análisis, Notes Notas). `i18n:check` must pass.
6. Colours only from tokens. Biome formats packages (`npx biome check --write --diagnostic-level=error <paths>`).

## Your worktree
Work only in the worktree and branch named in your task. Commit there in small steps, conventional commits, no attribution line of any kind. No push, no network, no other branch or worktree, no `git stash`. Do not start other agents. Shared files (`App.tsx`, `route.ts`, `ui/`, `shell/`, `app.css`, `parity.spec.ts`, `parity-allowlist.json`, `*.po`): change only what your area needs, since others edit them too.

## Checks (the computer is shared by several of you: two workers at most, name the specs, no full UI suite)
- `npx tsc --build`, `npx biome ci packages --diagnostic-level=error`, the unit tests of the packages you touched.
- In `parity.spec.ts`, point your screens at the new pages and states, and drop the entries of the pages listed as replaced in the review. `pnpm --filter @kinquiria/ui-tests exec playwright test src/parity.spec.ts --grep "<your screens>" --workers=1` passes in both themes.
- Your area's own specs pass; update those that describe the old page, and add a journey for each new behaviour. Refresh only your aria baselines, and read the difference.
- Take the application and the mockup side by side at 1440 × 900, light and dark, at rest and in the main states; **look** at every picture and fix what differs. Also once with `?lang=es`: nothing cut.
- Limit every command to about two minutes; run a long one in the background and split it.

- `parity.spec.ts` spreads over workers only with `--fully-parallel`: use `--fully-parallel --workers=2`, never more.
- Write test output and pictures to your folder in the scratchpad, not to the worktree: the disk of `/home` is nearly full.
- Menus: `ui/MenuButton.tsx` and `ui/ContextMenu.tsx`. Do not add another menu component; pressing a row that opens a submenu never closes it.
- An effect never returns what a DOM call returns (`scrollIntoView` gives a promise): use braces.

## Report (short, plain facts)
What was built, by page. What is not drawn, with its record. What differs from the mockup in look, all of it. What you chose where records or mockups disagree. What was moved or removed. Which checks ran, with their numbers, and which did not. Where the pictures are.
