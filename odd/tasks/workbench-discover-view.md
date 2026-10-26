# T7b: the Discover view, offline-first (ADR-0013 decisions 9, 19 and 20)

The visual source of truth is `docs/design/mockups/discover.html`; do not edit it. The data comes only from the server methods `discover.parse`, `discover.providers`, `discover.search` and `library.importFile`, plus the library methods. Read `packages/workbench-server/src/methods.ts` and `odd/tasks/workbench-server-discover.md` `## Observed`. Reuse the shell, hooks, `Icon`, routing, CSS approach and `APP_ROUTE` of the existing views, with no second pattern.

## Build it

- **Route `#/discover`.**
  - Add it under the Library activity, in the side panel's Vocabulary section *Discover*, as the mockup shows.
  - Add it to `APP_ROUTE` in `tests/ui/src/library-app.ts`.
- **Three modes in one results list** (decision 9: one input and one primary action per mode; detail behind a disclosure).
  - **Ask the agent.**
    - With no agent (decision 20), the mode shows *Agent unavailable* with the reason from `agent.status`.
    - With an agent, it shows a note: *Starts a session in the Agent view*.
    - The handoff to the Agent view is a link. Do not build agent-driven discovery here.
  - **Manual query builder.**
    - A text field for the typed query, with live `discover.parse`. A syntax error is shown inline, with its position.
    - The per-provider formatted query sits behind a disclosure.
    - Provider chips show the key state as an icon and words (*No key needed*, *Key set*, *Key missing*), never colour alone.
    - *Search* runs `discover.search`. Offline, the result area says *Offline: no network grant*, with each provider's status (`offline` or `inactive_no_key`). It is **not** an empty list that looks like "no results".
  - **From imported sources.** A file path field and *Choose file…* in Electron.
    - Choosing a file goes through the preload `dialog.chooseFolder` pattern. If a file chooser is needed, add `dialog.chooseFile` the same way in main and preload, and keep `window.workbench` at exactly `request` and `subscribe`.
    - Then a destination library select, which offers writable libraries only, and *Import*, which calls `library.importFile`.
    - The import report reads admitted / matched existing / degraded / in conflict, each with counts and the entries. It links to `#/library`.
    - Expansion by citations needs the network, so it shows *Expand by citations — needs a network grant* as visible text, not a disabled mystery button.
- **The summary line** is always one line with denominators, as in the mockup.

## Tests (RED then GREEN)

- **`tests/ui/src/discover.spec.ts`.** Use a fixture project, and the `.bib` the server fixture already has (`packages/workbench-server/src/fixtures/refs.bib`); copy it into the project in the test. In both themes:
  - aria snapshots for the manual builder with a parse error, the offline search result, and the import report;
  - zero serious or critical axe violations;
  - links resolve;
  - the static colours and tokens rules hold;
  - no console errors.
- **Behaviour:**
  - live parse and an error with its position;
  - the offline search shows each provider's status, and the test asserts no request leaves the loopback server (`guardNetwork`);
  - an import reports counts, and the new sources appear in `#/library`;
  - a read-only library is not offered;
  - the agent mode is unavailable with no driver.
- **Contract:** add `discover.contract.spec.ts`.
- **Snapshots:** the activity bar and side panel snapshots of the other views change only if you add a visible link. If you do, update them by hand (only that link) and say so.

## Allowed edit surfaces

packages/workbench-app/src/**
tests/ui/src/discover.spec.ts
tests/ui/src/discover.contract.spec.ts
tests/ui/src/library-app.ts
tests/ui/aria/**
odd/tasks/workbench-discover-view.md

## Checks

From the worktree root:

- `node_modules/.bin/tsc --build`;
- `pnpm --filter @gentle-science/ui-tests typecheck`;
- `pnpm --filter @gentle-science/ui-tests exec playwright test` on every app spec (`app`, `library`, `files`, `agent`, `discover`, every `*.contract.spec.ts` and `electron`), all passing;
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.

## Rules

- No new dependency, network, models or credentials.
- Never run `git stash`.
- Keep tool output short.
- Do not commit.
- Fill `## Observed`.

## Observed

Observed (2026-10-26, T7b, not committed):

- RED: `discover.spec.ts` (19 tests) and `discover.contract.spec.ts` (1) written first; on the light project, 19 of 19 and 1 of 1 failed (no `#/discover` route, so no Discover tabs).
- GREEN: `tsc --build` clean; ui-tests typecheck clean; `biome check .`: 0 errors, 4 warnings, 2 infos. Playwright on `app.spec library files agent discover electron` (every `*.contract.spec.ts` included): 149 passed, 3 skipped (the Electron dark-theme launches, skipped by design), 0 failed. Discover alone: 20 tests per theme, 40 runs, all passing.
- The full `playwright test` also runs `mockups.spec.ts` (the static mockup pages): 24 of its runs fail on axe and CSS findings inside the mockup HTML itself (context-menus, discover, keyword-map, ledger, library-chart, manuscript, map, notifications, reader, styleguide, library in dark). This unit touches none of those files; I did not run them on the previous commit to confirm they failed before.
- Built: route `#/discover` inside the Library activity (the `LibraryShell`, one tab "Discover", no dock); Vocabulary section with *Discover* in the Library side panel; modes Ask the agent, From sources, Build the query (mockup order) as the existing `Tabs` in a `look="modes"`, so there is one tablist pattern. Files are in `views/discover/`.
- Imported `vocabulary.css` and `discover.css` from the mockups in `app.css`; the app's own rules are in `styles/workbench.css`, tokens only.
- Snapshots changed by hand (only the new link, 4 lines each, both themes): `app-shell`, `library-table`, `library-manager`, `library-same-work`, `library-import-review`. New: `discover-build-error`, `discover-offline`, `discover-import` (written by Playwright, then the error position pinned by hand).
- Choices and deviations:
  - **Syntax error position** is shown 1-based (`position 10` for `at: 9`), as an editor shows a column; the server's `at` is 0-based. The server's `invalid query: ` prefix is dropped.
  - **Provider selection**: every provider is on by default, including those with no key, so the offline result shows `inactive_no_key` as the server reports it (the mockup disables them).
  - **Ask the agent** has no input: the only action is the link to `#/agent`, as no agent-driven discovery is built here. It reuses the Agent view's `Unavailable` component.
  - **Report entries** are source ids with their titles, looked up with `library.sources` (first 500); an id without a title shows the id alone. Conflicts show the pending id and the reason.
  - **Choose file…** is built (`dialog.chooseFile` in main and preload, `window.workbench` still exactly `request` and `subscribe`) but only the browser mode, where it is absent, is tested; the native dialog is not driven.
  - **Moved** `useDebounced` from `ImportContainer` to `ui/useDebounced.ts`; no behaviour change.
  - **Test harness**: `startLibraryApp` now gives the server `env: {}` and a `credentialsPath` of its own, so no test reads the person's credentials; `LibraryApp.credentialsPath` lets a test set a key.
- Not done: search results have no per-row Import (no server method takes a found work); no saved searches or run details; expansion by citations is text only.
