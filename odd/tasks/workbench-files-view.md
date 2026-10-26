# T5b: the Files view (ADR-0013 decisions 11, 19 and 20)

The visual source of truth is `docs/design/mockups/files.html`; do not edit it. The data comes only from the server methods `files.tree`, `files.read` and the `files.changed` event (read `packages/workbench-server/src/methods.ts` and `odd/tasks/workbench-server-files.md` `## Observed`). Build it the same way the Library view was built (T4, `odd/tasks/workbench-library-view.md` and its `## Observed`): reuse the shell, hooks, `Icon`, routing and the CSS approach exactly. Add no second pattern.

## Build it

- **Route `#/files`.** It adds a *Files* entry to the activity bar.
- **Side panel: the project tree.**
  - Use `role="tree"` with real `treeitem` children, and set `aria-expanded` only on dirs.
  - Keyboard navigation follows the WAI-ARIA tree pattern: ↑↓ move, → expands or enters, ← collapses or goes to the parent, Enter opens, Home and End jump.
  - Dirs load lazily, one `files.tree` call per expanded dir.
  - The *modified* and *new* markers show as an icon plus an accessible name, never colour alone. When the project has no VCS (`vcs: "none"`), show no markers and no error.
- **Main area: tabs of open files,** with a roving tabindex. Each tab has a close button and closes with Ctrl+W.
  - **Viewer by kind:**
    - **`text`:** monospace, read-only, with the truncation note when `truncated`.
    - **`csv`:**
      - a table with a sticky header, showing *rows 1 to N of totalRows*;
      - a dock pane *Column summary*, one entry per column. Numeric columns give min, max, mean and median, always with *n = count, missing = m*; text columns give distinct values and the top values.
    - **`image`:** an `<img>` from the data URL, with a meaningful `alt` (the file name). SVG goes only through `<img>`.
    - **`pdf`:** metadata and *Open in reader — not yet available*.
    - **`binary`:** size and type, nothing else.
  - **`files.changed`** refreshes the expanded dirs and open tabs that it names.
- **Context menu on a folder.** Shift+F10, the Menu key or a right-click opens an in-page menu (`role="menu"`) with:
  - *Import PDFs into library…*, which navigates to `#/library/import` with the folder prefilled (ADR-0013 decision 19);
  - *Copy path*.

  No other items yet, because unbuilt actions are hidden, not greyed (identity "Context menus").
- **No agent, no network, no new dependency.**

## Tests (RED then GREEN)

Put them in `tests/ui/src/files.spec.ts`, in the style of `library.spec.ts`, over a fixture project. Use `createFixtureProject`, plus a few files the test writes: a CSV with a missing value, a PNG, an SVG, a Markdown file, and a nested dir. Make it a git repository through `git init` and one commit, then one modified and one new file.

- In both themes:
  - aria snapshots for the tree plus a CSV with its summary, and for an image tab;
  - zero serious or critical axe violations;
  - links resolve;
  - the static colours and tokens rules hold;
  - no console errors.
- **Behaviour:**
  - keyboard tree navigation;
  - opening each kind;
  - the CSV summary reads its denominators;
  - a file written during the test appears through `files.changed`;
  - the folder menu's *Import PDFs into library…* lands on the import screen with the folder filled in.
- **Contract:** extend `library.contract.spec.ts`, or add a `files.contract.spec.ts`, so that every request and response the view makes passes the validators.

## Allowed edit surfaces

packages/workbench-app/src/renderer/**
tests/ui/src/files.spec.ts
tests/ui/src/files.contract.spec.ts
tests/ui/src/library-app.ts
tests/ui/aria/**
odd/tasks/workbench-files-view.md

## Checks

From the worktree root:

- `node_modules/.bin/tsc --build`;
- `pnpm --filter @gentle-science/ui-tests typecheck`;
- `pnpm --filter @gentle-science/ui-tests exec playwright test src/app.spec.ts src/library.spec.ts src/files.spec.ts src/library.contract.spec.ts src/electron.spec.ts` (and `files.contract.spec.ts` if created), all passing;
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.

## Rules

- Keep tool output short.
- Never run `git stash`.
- Do not commit.
- Fill `## Observed`.

## Observed

**Built (2026-10-26, not committed).**
- `src/renderer/views/files/`:
  - Container: `FilesShell` (tabs, active file, folder menu, Ctrl+W, `files.changed`).
  - Hooks: `useFileTree` (lazy, one `files.tree` per expanded dir, refresh of the dirs a change names) and `useFile` (one `files.read`, tagged with its path).
  - Presentational: `FileTree` (+ `TreeLegend`), `OpenFiles`, `FileViewer`, `ColumnSummary`, `FolderMenu`.
- Shared: `route.ts` has `#/files` and a hand-over for the import folder (`goImport`, `pendingImportFolder`, `clearImportFolder`); `ImportContainer` reads it once when it opens. `ui/clipboard.ts` is `copyText` moved out of `ReferenceDock` (reused, not duplicated). `Icon` gained `table`, `image`, `file-code`, `chevron-right`, `bar-chart`.
- Styles: `app.css` imports the mockup's `files.css` by relative path; `workbench.css` adds only what the static page lacks (header stickiness without a summary row, text and image areas, facts, the fixed-position menu). No colours of its own.
- Tests: `files.spec.ts` (15), `files.contract.spec.ts` (1), aria `files-csv` and `files-image` in both themes.

**RED.** Written before any view: `files.spec.ts` plus the contract, light theme only, 16 failed, 0 passed (no `#/files` route, no tree).
Real findings on the way to green:
- axe `aria-required-children` (critical): a close `<button>` beside a tab inside the tablist. Next try, a `tabindex=-1` button inside the tab: `nested-interactive`. See the close-button choice below.
- The contract test caught `library.libraries` on the way in, because `openApp` loaded `#/library` first and then changed the hash. `openApp` now loads any other route as the first page (token primed in `sessionStorage`).
- Tests that assumed the last root item is `papers/` (it is `libraries.json`), a tree name that includes the marker (`data/ modified`), and a keypress that raced the lazy load of a dir.

**GREEN (worktree root).**
- `node_modules/.bin/tsc --build` → 0. `pnpm --filter @gentle-science/ui-tests typecheck` → 0.
- `playwright test src/app.spec.ts src/library.spec.ts src/files.spec.ts src/library.contract.spec.ts src/files.contract.spec.ts src/electron.spec.ts` → 78 passed, 2 skipped (Electron in dark, as before), 0 failed.
- `files.spec.ts` + `files.contract.spec.ts` with `--repeat-each=5` → 160 passed, no flake.
- `node_modules/.bin/biome check .` → 0 errors, 4 warnings, 2 infos (unchanged). Biome does not cover `tests/ui`; those files are formatted with `biome format --stdin-file-path`.

**Outside the listed surfaces (parent approved).** Adding Files to the activity bar broke the Library link check, which accepted only `#/library*`. `library-app.ts` now exports one `APP_ROUTE` pattern (`library`, `files`, `agent` and their subpaths), and `library.spec.ts` uses it (2 lines). The ten snapshots with the activity bar (`library-{table,manager,same-work,import-review}` and `app-shell`, both themes) got the `Files` link added by hand; the diff is exactly `link "Files"` + its `/url`. Not regenerated, because the manager ones hold hand-edited path regexes.

**Choices and deviations.**
- **Close button.** ARIA forbids a control inside a tab, and axe fails both a sibling button in the tablist and a nested button (even `tabindex=-1`). So each tab shows a pointer-only close mark (`aria-hidden`), and the keyboard and assistive tech get a real *Close <file>* button in the viewer heading, plus Delete on a tab and Ctrl+W. A literal "close button in each tab" for keyboard users would need a different tab design.
- **Tree markup.** Divs with `role=tree` and `treeitem` (flat, with `aria-level`, `aria-setsize`, `aria-posinset`), because biome rejects `role=tree` on `ul`. Dirs have `aria-expanded`; files have none. Dirs also carry a marker when the server gives them a status (`data/ modified`).
- **Markers.** A dot (modified) or a ring (new), with `role=img` and the name *modified* or *new*; the legend appears only when `vcs` is `git`, and has no counts (only the loaded dirs are known).
- **Tabs refresh.** Only the active file is mounted; `files.changed` reloads it if a changed path is it or a dir above it. Other tabs are read again when activated. Expanded dirs refresh through the parent dir of each changed path.
- **Import prefill.** The folder is a project-relative path (`papers`), held in a module variable, since the route is a bare hash and `window.workbench` must stay at two keys.
- **Hidden entries** (`.git`, `node_modules`) are not requested (`includeHidden` unused). A deleted expanded dir drops out of the view quietly.
- **Files state is per visit.** Leaving for Library and coming back closes the tabs and the expanded dirs.
- **Duplicated** in `files.spec.ts`: `checkScreen` (from `library.spec.ts`, which does not export it).
- Not built (not in the spec): sorting or finding in the table, *Open in notebook*, Copy path on a file, refresh button, tab overflow scrolling.

**Seen only in tests, not by eye.** Nothing was looked at in a screenshot: layout, the sticky header, the menu position and the dock summary are checked by computed style and roles only. Clipboard was checked with granted permissions in Chromium only; Electron's Files view was not launched.
