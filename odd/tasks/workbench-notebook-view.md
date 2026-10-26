# T10b: the Notebook view (ADR-0013 decisions 10, 12, 13 and 20; ADR-0015 decision 3)

The visual source of truth is `docs/design/mockups/notebook.html`; do not edit it. The data comes only from the server methods:

- `notebook.list`, `notebook.read`, `notebook.save`, `notebook.run` and `notebook.cancel`;
- the events `notebook.output`, `notebook.run.done` and `notebook.changed`.

Read `packages/workbench-server/src/methods.ts` and `odd/tasks/workbench-server-notebook.md` `## Observed`. Reuse the shell, hooks, `Icon`, routing, CSS approach, `APP_ROUTE` and the Manuscript conflict card of the existing views.

## No new dependency

- **Code cells:** shown with the CodeMirror packages already added for Manuscript, using the Python legacy mode from `@codemirror/legacy-modes` and editable.
- **Markdown cells:** shown as plain text in a serif reading style. Add no Markdown renderer. List rendered Markdown as not built.
- **Rich outputs:** `text/plain` as preformatted text, `image/png` as an `<img>` from base64, and `error` with its name, value and traceback in the error tokens. `text/html` is **never** inserted as HTML. Show it as source text with a note, and test it.

## Build it

- **Route `#/notebook`**, with an activity bar entry *Notebooks*.
  - The side panel lists the notebooks.
  - The main area shows the cells full width.
- **The kernel state is always visible** in the header and the status bar. With no kernel (the default), it reads *No kernel: no managed environment or Jupyter server in this build*.
  - *Run* stays visible, but triggering it shows that same reason inline at the cell, as a status label with an icon. It is not a disabled mystery button.
- **Editing.**
  - Edit cells, add a code or Markdown cell, delete a cell, and move a cell up or down by keyboard.
  - *Save* (Ctrl+S) calls `notebook.save` with the conflict card.
  - Stored outputs stay unless a person clears them. *Clear output* is per cell.
- **With an injected kernel** (tests only):
  - *Run* streams outputs from `notebook.output` into the cell, and the run state is shown with words;
  - *Cancel* works;
  - outputs are not written to the file until *Save*. Say so in the UI: *Outputs are kept when you save*.
- **Not built, and hidden rather than greyed** (identity "Context menus"):
  - *Keep output as artifact* (needs a `Run` and an environment, D8);
  - agent-initiated runs (decision 13).

  List both in `## Observed`.

## Tests (RED then GREEN)

- **`tests/ui/src/notebook.spec.ts`**, over the fixture project, which has `analysis/coupons.ipynb`. In both themes:
  - aria snapshots of the notebook with no kernel, and of a run with a fake kernel;
  - zero serious or critical axe violations;
  - links resolve;
  - the static colours and tokens rules hold;
  - no console errors.
  - Add the fake kernel through the `library-app.ts` helper option, the way the agent option was added.
- **Behaviour:**
  - no kernel gives the inline reason on *Run*, and nothing else changes;
  - with the fake kernel, outputs stream, *Cancel* works, an error output renders, and the file on disk is unchanged until *Save*;
  - edit and save a cell, and the file changes while unknown keys survive;
  - the conflict card works;
  - `text/html` output is not rendered as HTML.
- **Contract:** add `notebook.contract.spec.ts`.

## Allowed edit surfaces

packages/workbench-app/src/**
tests/ui/src/notebook.spec.ts
tests/ui/src/notebook.contract.spec.ts
tests/ui/src/library-app.ts
tests/ui/aria/**
odd/tasks/workbench-notebook-view.md

## Checks

From the worktree root:

- `node_modules/.bin/tsc --build`;
- `pnpm --filter @gentle-science/ui-tests typecheck`;
- the full `pnpm --filter @gentle-science/ui-tests exec playwright test`: every app spec passes, and the only failures are the 22 known old-mockup findings;
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.

## Rules

- No new dependency, network, models, credentials, Python or Jupyter.
- Never run `git stash`.
- Keep tool output short.
- Do not commit.
- Fill `## Observed`.

## Observed

- **Built:** route `#/notebook` and the *Notebooks* activity entry (after Maps and notes, as in the mockup); `views/notebook/*`, `styles/notebook.css`, four icons (`notebook`, `play`, `arrow-down`, `eye-off`). Side panel lists the notebooks (`notebook.list`, an unreadable one shows *unreadable*). The main area is a toolbar (path, unsaved dot, *Save*, *Add code cell*, *Add Markdown cell*, the kernel chip) over full-width cells. Kernel state is also in the status bar (`extra` slot, like the Library and Agent). It reads *No kernel: no managed environment or Jupyter server in this build* by default (the server's `reason`), and *Kernel: python · idle|running* with a kernel.
- **No new dependency.** Code cells use the CodeMirror packages from Manuscript and `@codemirror/legacy-modes/mode/python` (already in the package). Each editor mounts in an open shadow root (strict CSP), with `--syn-*` colours from the mockup's `notebook.css`, imported unchanged in `app.css`. The editor's accessible name is in a `Compartment`, so it follows the cell when it is moved. Not lazy-loaded: CodeMirror is already in the main bundle (657 kB, 633 before the xyflow split).
- **Outputs.** `text/plain` as `<pre>`, `image/png` as `<img src="data:image/png;base64,…">` (alt = its `text/plain`), `error` as name, value and ANSI-stripped traceback on the error tokens. Order: png, then plain, then html. `text/html` is never inserted as HTML: with no plain form it is shown as source text with *HTML output is shown as source text, not rendered*; with one, the plain form is shown and a note says the HTML form is not rendered. Other mime types: a note naming them. React text nodes only, no `dangerouslySetInnerHTML`.
- **Decisions where the spec was silent:**
  - *Run* calls `notebook.run` even with no kernel, and shows the server's own `reason` inline (`role="status"`, icon, *No kernel: …*). Nothing else changes (tested: file bytes, Save disabled, no unsaved dot, stored output kept).
  - Run state in words: Running, Succeeded, Failed, Cancelled. No durations. *Run* becomes *Cancel run* while running (disabled until the run id is known).
  - Events and the answer to `notebook.run` may arrive in either order: a run is matched by cell until its id is known, and a run that ended before the answer is remembered.
  - The first output of a run replaces what the cell held; a run that ends `ok` or `error` with no output clears it; a cancelled one keeps what it had. Cell `execution_count` is not updated by a run.
  - *Outputs are kept when you save* shows under a cell with outputs from this session while the notebook has unsaved changes; it goes away after Save.
  - Dirty is a comparison of what would be saved with what was read, so undoing an edit clears it. An unedited cell is the very object that was read (byte-identical on save); an edited one stores its source as Jupyter's list of lines. Unknown keys survive by construction (cells are spread, never rebuilt) and are tested at top level, in metadata, on a cell and on an output.
  - New cells get an 8-hex `id` only when `nbformat_minor` ≥ 5; in an older file they get none and *Run* says why.
  - Conflicts: the Manuscript `ConflictCard` with `error.data.revision`; an outside change while nothing is unsaved reloads; while unsaved it raises the card. `notebook.changed` of our own save is ignored through a revision ref set before the state update.
  - Moving a cell is by its *Move cell up/down* buttons (Tab, Enter); the focus follows the cell, falling back to the other button at either end. I bound no shortcut: Alt+Arrow is CodeMirror's move-line, and Ctrl+Alt+Arrow is the desktop's.
  - Ctrl+S is handled once, on the main area, so it works from CodeMirror and from a Markdown textarea. Opening another notebook with unsaved cells asks first (in-app alertdialog).
  - Delete cell has no confirmation and no undo; nothing is written until Save, and *Reload theirs* or leaving discards.
- **Not built / hidden, not greyed (identity "Context menus"):** *Keep output as artifact* (needs a `Run` with a lockfile digest and an environment, D8); agent-initiated runs and the agent-cell bar (decision 13). Neither appears in the UI.
- **Not built, other:** rendered Markdown (cells are plain serif text; no renderer added); *Run all*, *Interrupt*, *Restart*, *Duplicate cell*, *New notebook*, the Kernel card (environment, lockfile, sandbox), tabs of open notebooks, the dock rail, `text/html`, SVG, JSON and LaTeX outputs, merging consecutive stream outputs, Tab to indent in a cell, a way to open a notebook from the Files view.
- **Snapshots:** new `notebook-view` and `notebook-run` in both themes. The *Notebooks* link was added by hand to 32 existing files (26 app snapshots, `manuscript-editor`, `manuscript-conflict` and `map-view` in both themes); only that link, 2 lines each. Mockup snapshots untouched. `APP_ROUTE` accepts `notebook`. A first dark run failed axe on the mockup's faint `.cell-kind` ink (contrast); `notebook.css` sets it to muted ink.
- **Test support:** `library-app.ts` has a `kernel` option (`test.use({ kernel: fakeKernel })`, like `agent`) and a `fakeKernel` that runs nothing: the words in a cell's source choose the outcome (`import pandas`, `polyfit`, `WAIT`, `HTML`, `PLOT`).
- **Tests:** `notebook.spec.ts` 15 tests, `notebook.contract.spec.ts` 2.
- **RED:** specs written first, against the build without the route. `playwright test notebook --project=light`: 17 failed, 0 passed (every one waiting for the cells). By mutation, each caught by the test named: `dangerouslySetInnerHTML` for HTML (the text/html test), a cell rebuilt without its unknown keys (the edit-and-save test), Cancel a no-op (the Cancel test and the contract walk).
- **GREEN:** `tsc --build` clean; ui-tests typecheck clean; `biome check .` 0 errors, 4 warnings, 2 infos; `vite build` ok. `notebook` both themes: 34 passed. Full Playwright: 295 passed, 5 skipped, 22 failed, all 22 in `mockups.spec.ts` (the known old-mockup axe findings, untouched; before: 261 passed). App node tests 20/20, ui-tests node tests 8/8.
- **Not done:** no commit, no push; no Electron launch test for this view (CodeMirror in a shadow root is already covered by Manuscript's).
