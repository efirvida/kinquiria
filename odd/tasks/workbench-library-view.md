# T4: the Library view (ADR-0013 decisions 9, 18 and 19; #190, #191)

The visual truth is in three mockups, which you must not edit:

- `docs/design/mockups/library.html`: the table and the reference detail;
- `library-manager.html`: the switcher, the manager, the resolution path and Same work;
- `folder-import.html`: setup, progress and the per-file review.

The data comes **only** from the `workbench-server` methods that T3b added; read `packages/workbench-server/src/protocol.ts` and `odd/tasks/workbench-server-library.md` `## Observed`. Never read files from the renderer, and never duplicate server logic.

## Build it in `packages/workbench-app/src/renderer/`

- **Shell layout,** as in `docs/design/identity.md` "Workbench layout": a title bar with the lockup from `PRODUCT_NAME`, an activity bar, a side panel, the main area with tabs, a dock with a Reference tab, and a status bar.
  - The activity bar shows only the views that exist so far (Library). Each entry is a link with `aria-current`.
  - Use hash routes: `#/library`, `#/library/manage`, `#/library/same-work`, `#/library/import`.
- **Container and presentational components.**
  - One container per screen talks to the bridge (`views/library/*Container.tsx`).
  - Presentational components take props only: `LibraryTable`, `ReferenceDetail`, `LibrarySwitcher`, `LibraryManager`, `ResolutionPathEditor`, `SameWork`, `FolderImport` and `ImportReview`.
  - A small `useRequest` and `useEvent` hook layer sits over the bridge. Add no state library.
- **Styles.**
  - Import `docs/design/tokens.css` and reuse the mockups' shared stylesheet `docs/design/mockups/mockup.css`, plus the page CSS you need (`library.css`, `library-manager.css`, `folder-import.css`), by relative import. That keeps one source of truth.
  - If a mockup CSS file cannot be imported cleanly (for example it pulls a remote font), port only the needed rules into `src/renderer/styles/` and say why in `## Observed`.
  - No hard-coded colours. Light and dark are both required.
- **Behaviour.**
  - **Switcher:** the side panel lists the resolution path from `library.libraries`, with *All libraries in the path* first. Choosing an entry filters `library.sources`. States show an icon plus words: *Ready*, *Missing*, *Id mismatch* or *Unnamed*.
  - **Table:** a filter field and the columns Title, First author, Year, Library (a neutral chip), PDF and Searchable.
    - Arrow keys move the selection, and Enter or click opens the detail in the dock.
    - Selection uses `role="grid"` with `aria-selected`, or a table with `aria-current`. Never use `aria-selected` on a plain `tr`.
  - **Reference detail (dock):** metadata, the qualified reference with a copy button, the *Full text* block with *Imported from … · import … · date* and the Searchable label, and the provenance.
  - **Manager:**
    - registered libraries with *New library…*, *Add an existing folder…*, *Rename…* and *Remove from the list*;
    - *Rename…* opens an in-app confirmation dialog (`role="alertdialog"`, focus trapped, Esc cancels) and then calls `library.rename` with `confirmed: true`;
    - the **resolution path editor:** *Move up* and *Move down* buttons (drag is optional), a read-only switch (`role="switch"`, with the thumb position and a label), and a share select with the *recorded, not enforced* note;
    - *Add a library to the path*, and *Save path* (`library.path.save`).
  - **Same work:** the groups from `library.sameWork`, side by side, with the *differs* label and icon. *Copy into another library…* is visibly disabled and reads *Not yet available*.
  - **Import:**
    - **Setup:** a folder field (a text path inside the project) and *Choose folder…*, which only Electron shows. *Choose folder…* asks main through the preload: route a request named `dialog.chooseFolder` to `ipcRenderer.invoke`, and keep `window.workbench` at exactly `request` and `subscribe`. Main runs `dialog.showOpenDialog` and returns a path or `null`.
    - **The rest of setup:** the destination select, which offers writable libraries only; *Look up DOIs online*, off, with the network-grant note (turning it on is refused by the server, and the refusal is shown); and the pre-count from `import.folder.preview`.
    - **Progress:** from `task.updated` events, with a teal bar, `File n of N`, the current file, running counts, *Cancel* and *Resume* (which starts again).
    - **Review:** the summary line with the denominator, filter chips and one row per file, with the exact labels of decision 19. The actions that need missing library operations (picking a candidate, typing a DOI) are visible and read *Not yet available*.
    - **Reloading the window** shows the running task again (`tasks.list`).
  - **Library changes:** on `library.changed`, refresh what is shown.
- **Keyboard and accessibility:**
  - every action reachable by keyboard, with a visible teal focus ring;
  - tabs with a roving tabindex and arrow keys;
  - no colour as the only channel;
  - scroll regions focusable and labelled;
  - no visible text containing "gentle" or the name of an internal agent.
- **Electron main** passes the registry path from the env `WORKBENCH_REGISTRY` (for tests), defaulting to `<userData>/libraries.json`, and handles `dialog.chooseFolder`.

## Tests (RED first, then GREEN), in `tests/ui` in the style of `src/app.spec.ts`

- **`src/library.spec.ts`:** start `serveHttp` in-process over a fresh `createFixtureProject` (exported by workbench-server) for each test. In both themes:
  - aria snapshots for the table with a detail open, the manager, Same work, and the import review after a completed import of the fixture's `papers/`;
  - zero serious or critical axe violations on each of these four screens;
  - every local link and asset resolves;
  - the static colours and tokens rules hold for the renderer CSS;
  - no console errors.
- **Behaviour tests:**
  - keyboard row navigation and opening the detail;
  - filtering by a library;
  - *Move up*, then *Save path*, changes the order the next `library.libraries` returns;
  - rename needs the dialog;
  - the import shows progress, ends with the per-file outcomes, and cancel and resume work;
  - turning on *Look up DOIs online* shows the refusal.
- **Contract test (`src/library.contract.spec.ts`):** record every `/rpc` request and response the view makes during a full walk of the four screens (with `page.route`, or by reading the server side), and check that each passes the protocol validators. Also assert that the view never calls a method outside the `Methods` map.
- **No agent (ADR-0013 decision 20).** The view must never touch the driver or a model.
  - The server has no driver at all.
  - A test asserts that the Library view works fully, and that no request ever names an agent method.
  - The Electron launch test starts with no model configured.
- **`src/electron.spec.ts`:** extend it. The real app, over a fixture project with `WORKBENCH_REGISTRY` set, shows fixture rows in the Library table, read through the utility process.

## Allowed edit surfaces

packages/workbench-app/**
tests/ui/**
odd/tasks/workbench-library-view.md

## Checks

From the worktree root:

- `node_modules/.bin/tsc --build`;
- `pnpm --filter @gentle-science/ui-tests typecheck`;
- `pnpm --filter @gentle-science/ui-tests exec playwright test src/app.spec.ts src/library.spec.ts src/library.contract.spec.ts src/electron.spec.ts`, which must pass entirely. Do not run or touch the old mockup spec;
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.

If the server lacks something the view needs, **do not change the server**. List it in `## Observed` and show the gap as *Not yet available*.

## Rules

- No new dependency.
- No network, models or credentials.
- Do not commit.
- Fill `## Observed`, including what you saw only in tests and never by eye.

## Observed

**Built (2026-10-25, not committed).**
- `packages/workbench-app/src/renderer`:
  - `bridge/bridge.tsx` (`BridgeProvider`, `useRequest`, `useEvent`, `messageOf`), `route.ts` (hash routes), `ui/{Icon,Tabs,StatusLabel,Modal}.tsx`, `styles/workbench.css`, and `app.css`, which now only imports `tokens.css`, `mockup.css`, `library.css`, `library-manager.css` and `folder-import.css` from `docs/design/mockups` by relative path, plus `styles/workbench.css`.
  - `views/library/`: containers `LibraryShell`, `LibraryContainer`, `ReferenceDock`, `ManagerContainer`, `SameWorkContainer`, `ImportContainer`. Presentational: `LibrarySwitcher`, `LibraryTable`, `ReferenceDetail`, `LibraryManager`, `ResolutionPathEditor`, `ManagerDialogs`, `SameWork`, `FolderImport` (setup and progress), `ImportReview`.
  - `App.tsx` is the shell: title bar with `PRODUCT_NAME`, activity bar (Library only, `aria-current`), side panel, tabs, a dock with a Reference tab, status bar (the one `role="status"`, "Connected · protocol 1 · name", plus the path summary and any library that is missing).
- `transport.ts`: the token from `#token=` is kept in `sessionStorage`, so that route hashes can replace it and a reload still connects.
- Electron: `main.ts` passes `--registry` (`WORKBENCH_REGISTRY`, else `<userData>/libraries.json`) to the utility process and handles `dialog.chooseFolder` with `dialog.showOpenDialog`, only for its own window. `preload.cts` routes a request named `dialog.chooseFolder` to `ipcRenderer.invoke`; `window.workbench` still has exactly `request` and `subscribe`.
- Tests: `tests/ui/src/library-app.ts` (fixture project, in-process `serveHttp`, helpers), `library.spec.ts` (17 tests), `library.contract.spec.ts` (2), `electron.spec.ts` (+1), `app.spec.ts` (updated). Committed aria snapshots: `aria/{light,dark}/library-{table,manager,same-work,import-review}.aria.yml`; `app-shell.aria.yml` regenerated (an empty project now shows the Library shell with an unnamed `default` library, *Missing*).
- No new dependency.

**RED.**
- `library.spec.ts` against the old shell (before any view existed): 14 failed, 1 passed (the CSS rules test, which only needs a stylesheet). The contract and Electron tests were written in the same pass.
- First runs of the finished app: the four screen snapshots failed with `A snapshot doesn't exist … writing actual` (read before committing). Two real bugs the tests found: `waitUntil: "networkidle"` never settles because the SSE stream stays open (changed to `load` plus waiting for the status line, in `app.spec.ts` too); and the built CSS held `#0000`, because Vite's minifier rewrites `transparent` (set `build.cssMinify: false` so the shipped CSS can be checked).
- A late flake, found with `--repeat-each=8`: Tabs read `selected`, which lags a render behind fast key repeats; the key now acts on the focused tab. 20 of 20 pass after the fix.

**GREEN (worktree root).**
- `node_modules/.bin/tsc --build` → exit 0. `pnpm --filter @gentle-science/ui-tests typecheck` → exit 0; its node tests → 8 pass.
- `playwright test src/app.spec.ts src/library.spec.ts src/library.contract.spec.ts src/electron.spec.ts` → 46 passed, 2 skipped (Electron in dark, with a reason), 0 failed.
- `node_modules/.bin/biome check .` → 0 errors, 4 warnings, 2 infos. Eight `biome-ignore` comments (one is the `useExhaustiveDependencies` of two hooks), each with a reason: scroll regions need `tabIndex`, the grid role, the dialog's key handling and `aria-modal`.

**Seen only in tests, not by eye.** I looked at screenshots of the table with a detail open (light), the manager (dark) and the import (light), taken by a throwaway spec that is deleted. Everything else was checked by the specs only: both themes' snapshots, axe (zero serious or critical on the four screens), links and assets, CSS rules, console errors, the keyboard and the dialogs.

**Findings and gaps.**
- *Server gaps (not changed, shown as is):*
  - A task carries no folder, no library and no current file. The progress shows `File n of N` and no file name. The view remembers the folder and library of the runs it starts in `sessionStorage`, to show them again after a reload and to resume.
  - No candidates for ambiguous files, no operation to pick one or to type a DOI, no copy between libraries: *Choose a candidate…*, *Check metadata*, the DOI-or-title field and *Copy into another library…* are disabled and read *Not yet available*.
  - `app.info` has no project directory, so the folder field takes a project-relative path (the Electron dialog returns an absolute one, and the server decides if it is inside).
  - `library.path.save` emits no `library.changed`; the manager reloads by itself after saving.
  - The offline fixture never yields `identified` or `identified_from_header`: those rows, filters and counts render from the same code, but only the other four outcomes were seen in a browser.
  - Import speed falls as the library grows: about 35 ms per file at 12 sources, and a 60-file folder takes about 15 s. That is why the cancel test can catch a running task.
- *Choices:*
  - *Look up DOIs online* is a switch that only records the wish. The server refuses at *Start import*, and the refusal is shown and the switch goes back to off. Nothing is probed when it is toggled, and no task is created.
  - *Retry* on a failed row and *Resume* both start the whole folder again; known files come back as *Already in the library*.
  - Same work shows every group on one screen; *Open* goes to the table with the reference in the dock.
- *Not built:* drag to reorder (optional; Move up and Move down exist), *Show in file manager*, removing a row from the path (there is no control for it), an icon-only theme menu, and exercising the native folder dialog (the test checks that the button exists and that the bridge keeps two keys, not the dialog itself).
- *Left as the mockup has it:* the Agent tab of the dock is absent (decision 20), and IBM Plex is not bundled, so the token font stacks fall back to system fonts.
- *Test details:*
  - Playwright turns digits in names into `\d+` in the snapshots. The manager snapshots hold hand-edited regexes for the temporary project path (`.*\/project\/libs\/thesis`); regenerate and edit again if they change.
  - A hidden headless Electron window is 1 × 1 px, so the Electron test calls `setContentSize` before clicking.
  - The Electron tests now set `XDG_CONFIG_HOME` to a temporary directory, so the real `userData` is never read, and the Library test removes provider keys from the environment (no model is configured).
  - The big-folder tests copy `papers/new-a.pdf` with a distinct trailing comment per copy, so each gets its own hash.
- Another session committed `workbench-server` files methods while I worked; `tsc --build` was red inside the server for a while, and I iterated with `vite build` and a temporary Playwright config (deleted).

**Package build is self-sufficient (extra item).**
- `tsconfig.renderer.json` already referenced `../workbench-server`; `tsconfig.node.json` (main and preload) did not. I added `"references": [{ "path": "../workbench-server" }]` to it.
- Negative control: with the server's `dist` moved aside, the reference removed, and `tsc -b tsconfig.node.json` run in the package, `preload.cts(11,8): error TS2307: Cannot find module '@gentle-science/workbench-server/protocol'` (plus a TS7006 that follows from it).
- With the reference restored and the server's `dist` moved aside again (not deleted: the sandbox refuses `rm -r`), `pnpm --filter @gentle-science/workbench-app build` alone exits 0, rebuilds `packages/workbench-server/dist` (`protocol.d.ts` is back) and emits `dist/preload/preload.cjs` and `dist/renderer/index.html`. Root `tsc --build` exits 0 and `biome check .` stays at 0 errors, 4 warnings, 2 infos. Not tested: a truly fresh clone with no `node_modules`.
