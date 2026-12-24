# The simplified interface, in the application

Started 2026-12-23 on `work/ux-simplify`. The mockups are done; each page of the application follows its mockup.
Rules: `CLAUDE.md`, ADR-0075 (nothing drawn that is not built), ADR-0076 (every sentence through Lingui, Spanish with it).

## A page is done when

1. It has the regions, controls, names and states of its mockup, except what no server method serves: that is left out and listed in `tests/ui/parity-allowlist.json` with the record that decides it.
2. Its sentences go through Lingui and `i18n:check` passes, with Spanish.
3. Its parity test, its own specs and its accessibility baselines pass in light and dark.
4. The orchestrator has looked at the page beside its mockup, in both themes.

## Units

- [x] U0. Shell: side bar, status bar, *For you*, Ctrl+K, language, names in the side bar.
- [x] U1. Files: tree, text, table and chart, media, leaving dialog.
- [x] U2. The manuscript inside Files.
- [x] U3. Library: table, reference, libraries, imports, bibliometrics.
- [x] U4. Vocabulary: keywords, review, taxonomy, map, old projects.
- [x] U5. Analysis: notebooks and environments, one place. Scripts (ADR-0073) after it: done, without jobs.
- [x] U6. Agent and its dock; Claims; the review by a panel; For you. Left out, each with its record in `tests/ui/parity-allowlist.json`: `agent-review.html`, a person on the panel, evidence added to a claim, what the agent remembers.
  With U6: `agent.contract.spec.ts:170` (no agent) must also expect the lists that *For you* reads (`environments.status`, `imports.list`, `manuscript.proposals`, `vocabulary.proposals.list`).
- [ ] U7. Reader; Notes and maps.
- [x] U8. Settings and Welcome; pixi downloaded after a confirmation.
  Welcome first (owner, 2026-12-23: it showed scroll bars that should not exist). The window itself never scrolls; Welcome does not scroll at 1280 × 720 or 960 × 700 with up to five projects. A test holds both. With U8: the baselines of `settings.spec.ts` and `settings.spec.ts:277`.
- [ ] U9. Discover as one page (ADR-0074). Keep every function of the present builder (`views/discover/query.ts`, `useBuild.ts`): groups, NOT, fields, text, expansion, sources, plan loaded from the agent. New: vocabulary panel, themes with those below, words unticked, entry from Vocabulary (U4 makes the links). `discover.spec.ts` still expects the older shell and side panel (*Relevance* in the status bar, the *Keywords* link, *Saved mesh*, the snapshots): bring it to the new page here.
- [ ] U10. One menu component (`ui/Menu.tsx`, `ui/MenuButton.tsx`, and the two looks and the second `MenuButton` of `ui/ContextMenu.tsx`); the mockups replaced are deleted; full UI suite; merge into `main`.

Then the features no page has yet, by `docs/design/ux-review-2026-12-23.md`.

## Roles and reviews

- **Decided on 2026-12-23:** ADR-0078 (seven roles), ADR-0079 (the panel) and the end of code sessions (ADR-0077). U6 and U8 follow the mockups changed for them: `agent.html` (no code sessions), `agent-review.html`, `reviewer-panel.html` (new) and `settings-models.html` (seven kinds of work, as the server has them now).
- **Open:** how the analyst works (ADR-0077), when to delegate (ADR-0078 decision 7), the voice of the writer (ADR-0080, proposed).
- **Done:** the models and thinking of Settings reach the delegated work (`packages/harness/src/delegation/routes.ts`); a chosen model out of reach blocks that work with its reason. `views/settings/Models.tsx` works with the seven rows but keeps its old look: U8 rebuilds it. A panel still has one judge: only the first model of *Judging* is used until ADR-0079 is built.

## Asked by the owner on 2026-12-23, after the units above

- [x] U11. Put things into the manuscript by looking at them (ADR-0081): the window with a preview, the rows of the completion, the bar over the text.

## Found on the way

- Fixed: opening a project blocked the server for 3.7 s, counting on disk the size of the environments before answering `environments.status`. They are counted apart now, and `environments.changed` says when they are known (56 ms).

## Unfinished work in other branches (2026-12-23)

- `work/ux-reader` (U7): the reader is built, wip (6 of 28 journeys fail, parity without its entries, dark not run); Notes and maps not started.
- `work/ux-discover` (U9): logic and server only; the page follows `discover-search.html`; the renderer may not build. A Crossref OR search asks for one page too many.
