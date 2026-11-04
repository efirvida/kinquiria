# JupyterLab notebook UX inventory and gap analysis

**Date:** 2026-11-04
**Question:** what does a JupyterLab / Jupyter Notebook 7 user rely on in a notebook, and what of it is missing, different or better in ours?
**Scope:** `packages/workbench-app/src/renderer/views/notebook/*`, `packages/workbench-server/src/notebook*.ts`, `kernel.ts`, `kernel_worker.py`, the notebook mockups and ADR-0033/0043/0044/0050–0053/0062.
**Nothing in the repository was changed except this file.** Scripts, notebooks and screenshots are in `/tmp/jlab-ux` (outside the repo).

Reading guide: sections 1–2 say how this was made; 3–5 are the Jupyter side (shortcuts, menus, observed behaviour); 6 is the gap table; 7 is where we are better; 8 is the order to build the K items. Anything not observed or not checked is marked **unverified**.

## 1. Versions installed (pixi, conda-forge, `/tmp/jlab-ux`)

| Package | Version |
|---|---|
| python | 3.15.2 |
| jupyterlab | 4.6.5 |
| notebook (Jupyter Notebook 7) | 7.6.4 |
| notebook-shim | 0.2.4 |
| jupyter_server | 2.21.1 |
| jupyterlab_server | 2.28.1 |
| jupyter_core / jupyter_client | 5.9.1 / 8.10.0 |
| jupyter-lsp | 2.3.1 |
| ipykernel | 7.4.0 |
| pandas | 3.1.0 |
| matplotlib | 3.11.2 |

Chromium came from the repo's `playwright-core` 1.61.1 (driven from `/tmp/jlab-ux/scripts/*.mjs`).

## 2. Method

1. **Source of truth for commands, keys and menus:** the schemas installed under `.pixi/envs/default/share/jupyter/lab/schemas/@jupyterlab/*` and `@jupyter-notebook/*` (`jupyter.lab.shortcuts`, `jupyter.lab.menus`, `jupyter.lab.toolbars`, `context`), extracted by `/tmp/jlab-ux/extract.py` (all `shortcuts_all.txt`).
2. **Live registry:** JupyterLab was started with `--expose-app-in-browser`, and `window.jupyterapp.commands` / `keyBindings` were dumped (`/tmp/jlab-ux/commands.json`, 298 commands, 163 key bindings). The schema and the live registry agree.
3. **Menus** were read from the open DOM menus (`/tmp/jlab-ux/menus.json`); context menus were opened by right-click on four targets.
4. **Behaviour** was observed by driving JupyterLab 4.6.5 with Playwright against a sample notebook (code, markdown with math, raw, DataFrame, matplotlib figure, `1/0`, 200 lines of print, `input()`, a 3-second loop, HTML and Math display). Screenshots are in `/tmp/jlab-ux/shots/` (light theme unless noted: `01`–`04` were taken in the dark theme before I set the theme).
5. **Settings used:** `windowingMode: none` was set so off-screen cells are drawn; otherwise defaults.
6. **Not driven:** the Notebook 7 shell itself (its extras come from its schemas only: `O` toggle outputs, *Cell Type* submenu, *Trust Notebook*, *Edit Notebook Metadata*, *Toggle Zen*, *Full width*, *Open in JupyterLab*). Everything marked "N7" is **unverified live**.
7. **Our side was read from code, not run.** "Status in ours" is by code reading with file:line; I did not start our app in this task. Where a feature is likely present through CodeMirror's default keymap but I did not confirm it, it says **unverified**.

## 3. Keyboard shortcuts (command mode vs edit mode)

JupyterLab has two modes. *Command mode* (blue bar; selector `.jp-Notebook.jp-mod-commandMode`) takes single-key shortcuts and applies to the whole selection; *edit mode* (green bar) is the editor. Observed: click in an editor = edit; `Esc` or `Ctrl+M` = command; `Enter` = edit; click on the left prompt = command with that cell selected. Status bar says `Mode: Command` / `Mode: Edit`.

Our app has no modes: a cell is a focusable `<section>`; `Enter` on it opens its editor, `Esc` leaves it (`CellView.tsx:381-399`). Everything else below that is "missing" has no handler anywhere in `views/notebook/` (only global key listener: Ctrl/⌘+S at `NotebookShell.tsx:263-270`; the only others are the editor keymap in `python.ts:150-188`).

Class: **K** behaviour only, **V** needs a visual element the mockups do not draw, **X** differs by ADR.
"Same" means the same effect on the same keys.

### 3.1 Running

| Command | Keys | Mode | Ours | Class | Evidence |
|---|---|---|---|---|---|
| `notebook:run-cell-and-select-next` | Shift+Enter | edit, command | **same** (runs, goes to next cell in cell focus; at the last cell adds a code cell and edits it, as Jupyter does) | — | `NotebookShell.tsx:148-175`, `CellView.tsx:384-388`, `python.ts:179`, ADR-0062 §5. Observed JL: command mode stays command; at last cell a new cell is added and **edit mode** entered (shot 03) |
| `notebook:run-cell` | Ctrl/⌘+Enter | edit, command | **same** (runs, focus stays on the cell) | — | same files, `python.ts:172` |
| `notebook:run-cell-and-insert-below` | Alt+Enter | edit, command | missing | K | no handler. Observed JL: inserts a cell below and enters edit mode |
| `notebook:run-all-above` / `run-all-below` ("Run Selected Cell and All Below") | menu only | — | missing (`runAllNotebook` runs all only) | K for palette/keys, V for menu | `NotebookShell.tsx:128-146` |
| `notebook:run-all-cells` | menu, toolbar | — | **same** (button "Run all") | — | `Toolbar.tsx:35-43` |
| `notebook:restart-run-all` | toolbar ⏭, menu | — | missing (Restart and Run all in one action) | V | toolbar has only Run all / Interrupt / Restart / Clear outputs |
| `notebook:restart-and-run-to-selected` | Kernel menu | — | missing | V | — |
| `notebook:render-all-markdown` | Run menu | — | n/a (markdown renders when not being edited) | — | `CellView.tsx:563-567` |
| `notebook:run-in-console` | menu | edit | missing (no console) | V | — |
| `notebook:select-last-run-cell` | none | — | missing | K | — |

### 3.2 Modes and cell selection

| Command | Keys | Mode | Ours | Class | Evidence |
|---|---|---|---|---|---|
| `enter-command-mode` | Esc, Ctrl+M | edit | **different**: Esc leaves the editor and focuses the cell; Ctrl+M missing | K | `CellView.tsx:390-393` |
| `enter-edit-mode` | Enter | command | **same** (Enter on focused cell edits) | — | `CellView.tsx:394-397` |
| `move-cursor-up/down` | ↑ ↓ , K J | command | missing. A cell does not take arrows; Tab is the only way between cells (and between the cell's own buttons) | K | no handler; `CellView.tsx:373-374` |
| `extend-marked-cells-above/below` | Shift+↑ / Shift+K, Shift+↓ / Shift+J | command | missing: our selection is one key (`selected` string) | K | `NotebookShell.tsx:59, 366` |
| `extend-marked-cells-top/bottom` | Shift+Home, Shift+End | command | missing | K | — |
| `select-all` | Ctrl/⌘+A | command | missing | K | — |
| `deselect-all` | menu | — | missing | K | — |
| Shift-click / Ctrl-click on prompt | mouse | — | missing (JL observed: Shift-click on a prompt selects the range; Ctrl-click only selects that one cell, it does not add) | K | shot 01 |
| `move-cursor-heading-above-or-collapse` / `…below-or-expand` | ← → | command | missing | V (needs a collapse indicator) | — |
| `collapse-all-headings` / `expand-all-headings` | Ctrl+Shift+← / → | command | missing | V | — |
| `toggle-heading-collapse` | none | — | missing | V | — |

### 3.3 Editing cells

| Command | Keys | Mode | Ours | Class | Evidence |
|---|---|---|---|---|---|
| `insert-cell-above` | A | command | missing (only "+ Code" / "+ Markdown" below the selected cell) | K | `NotebookShell.tsx:99-105`, `Toolbar.tsx:62-69` |
| `insert-cell-below` | B | command | **different**: toolbar buttons only, no key | K | same |
| `insert-heading-above/below` | Shift+A / Shift+B | command | missing | K | — |
| `delete-cell` | D, D | command | **different**: trash button only, no key, no undo | K | `CellView.tsx:470-478` |
| `cut-cell` / `copy-cell` / `paste-cell-below` | X / C / V | command | missing (no cell clipboard) | K | `document.ts` has no clipboard |
| `paste-cell-above`, `paste-and-replace-cell` | menu | — | missing | K | — |
| `duplicate-below` | cell toolbar | — | **same** (button "Duplicate cell") | — | `CellView.tsx:448-456`, `document.ts:290` |
| `undo-cell-action` / `redo-cell-action` | Z / Shift+Z | command | missing: JL observed that `z` restores a deleted cell and `Shift+Z` deletes it again; we have no undo of cell operations | K | `document.ts:246-310` (no history) |
| `change-cell-to-code` / `markdown` / `raw` | Y / M / R | command | missing; there is no way to change a cell's type, and "+" can only make code or markdown (a raw cell can be read but not made) | K | `NotebookShell.tsx:99`, `CellView.tsx:570-574` |
| `change-cell-to-heading-1..6` | 1–6 | command, markdown cell | missing | K | — |
| `merge-cells` | Shift+M | command | missing | K | — |
| `merge-cell-above` / `merge-cell-below` | Ctrl+Backspace / Ctrl+Shift+M | command | missing | K | — |
| `split-cell-at-cursor` | Ctrl+Shift+- | edit | missing | K | — |
| `move-cell-up/down` | Ctrl+Shift+↑ / ↓ | command | **different**: arrow buttons only, no keys (keyboard focus moves between the buttons: `CellView.tsx:297-307`) | K | `CellView.tsx:421-441` |
| drag a cell by its prompt | mouse | — | missing | V (drop marker) | shot 26. JL: drag from the prompt shows a drop line; dropped cell becomes selected; `z` undoes it |
| `notebook:toggle-all-cell-line-numbers` | Shift+L | command | **different**: line numbers are always on | K | `python.ts:151` |
| `toggle-render-side-by-side-current` | Shift+R | command | missing | V (layout) | shot 12 |
| `hide/show-cell-code`, `…outputs`, `…-all-…` ("Collapse Selected Code"…) | menu; click on the left bar; N7 `O` | command | missing | V (the bar, the "hidden" placeholder) | observed: click on the output bar hides the output; click on the input bar hides the input (shot 09) |
| `toggle-output-scrolling` / `enable` / `disable` | context menu | — | missing | V | observed: a 200-line output is 3400 px tall and **not** auto-scrolled; the toggle makes it 312 px (shot 10) |
| `clear-cell-output` | Edit menu, context menu | — | **different**: only "Clear outputs" for all cells (ADR-0033 d.5 removed the per-cell button) | X | `NotebookShell.tsx:255-258`, ADR-0033 decision 5 |
| `clear-all-cell-outputs` | Edit menu | — | **same** (toolbar "Clear outputs") | — | `Toolbar.tsx:70-73` |
| `access-previous/next-history-entry` | Alt+↑ / Alt+↓ | edit | missing; off by default in JL (`accessKernelHistory: false`). **unverified live** | K, low | — |
| `create-output-view` | context menu | — | missing | V | — |

### 3.4 Kernel

| Command | Keys | Mode | Ours | Class | Evidence |
|---|---|---|---|---|---|
| `kernelmenu:interrupt` | I, I | command | **different**: button only (and disabled when nothing runs); JL interrupts with no dialog and shows a `KeyboardInterrupt` traceback (observed) | K (keys) | `Toolbar.tsx:45-56`; ADR-0053 |
| `kernelmenu:restart` | 0, 0 | command | **different**: button only; **no confirmation** (JL asks "Restart Kernel? … All variables will be lost." with a "Do not ask me again" box, observed) | K (keys), V (dialog) | `NotebookShell.tsx:192-204`, `Toolbar.tsx:57-67`; shot 08 |
| `restart-and-clear` / `restart-run-all` / `restart-run-to-selected` | menu, toolbar | — | missing, each asks the same dialog in JL (observed texts identical: "Restart Kernel?") | V | — |
| `kernelmenu:reconnect-to-kernel`, `shutdown`, `shutdownAll`, `change` | menu | — | missing (one kernel per notebook from its environment; no change of kernel) | V; change-kernel partly X by ADR-0050/0062 d.9 | — |
| `filemenu:close-and-cleanup` | Ctrl+Shift+Q | — | different: closing a tab with unsaved changes asks (`askClose`), kernel is not shut down by it | V | `NotebookShell.tsx:92-95`; JL dialog "Shut down the notebook? Are you sure you want to close "sample.ipynb"?" (observed) |

### 3.5 Editor (CodeMirror 6 in both; JL list from `codemirror-extension`, `completer-extension`, `tooltip-extension`)

| Command | Keys | Ours | Class | Evidence |
|---|---|---|---|---|
| Tab completion (kernel) | Tab (at non-line-start) | **different**: completions open as you type, Tab accepts only when the list is open, otherwise Tab leaves the cell (ADR-0062 d.3). JL (observed with 80 ms key delay): Tab opens the list `DataFrame / class`; Enter accepts | K | `python.ts:156-165`, `kernel_worker.py:335` |
| Tab indents / Shift+Tab dedents | Tab, Shift+Tab (selection) | **different**: our Tab never indents (`defaultKeymap` has no `indentWithTab`; Tab is left to the page) | K | `python.ts:164`, `188` |
| Tooltip / signature (inspector) | Shift+Tab | missing. Observed: Shift+Tab after `pd.DataFrame(` shows "Init signature: pd.DataFrame(…)" in a popup (shot 14) | V | worker has `inspect` for variables only (`kernel_worker.py:418`) |
| Contextual help panel | Ctrl+I | missing | V | shot 17 |
| Toggle comment | Ctrl+/ | probably present via CodeMirror `defaultKeymap`; **unverified** | K | `python.ts:188` |
| Select next occurrence | Ctrl+Shift+D | missing (search keymap not loaded) | K | — |
| Delete line | Ctrl+D, Ctrl+Shift+K | Ctrl+Shift+K is in CM default; Ctrl+D is not. **unverified** | K | — |
| Undo / redo in editor | Ctrl+Z / Ctrl+Y or Ctrl+Shift+Z | **same** (`history()`) | — | `python.ts:153,188` |
| Find / replace in notebook | Ctrl+F, Ctrl+H, Ctrl+G | missing | V | shots 15, 16: overlay with find, replace, replace all, "-/3" counter, case / word / regex toggles, filter for selected cells and for outputs; searches rendered markdown source, code and outputs |
| Go to line | menu | **same** for errors only ("go to line" on a traceback, `Outputs.tsx` `onGoTo`) | — | `Outputs.tsx:113-128` |
| Word wrap, match brackets, code folding, minimap | View menu | line wrapping is always on (`python.ts:154`); the rest missing | V | — |

### 3.6 Application-level shortcuts that a notebook user also meets

| Command | Keys | Ours | Class |
|---|---|---|---|
| `docmanager:save` | Ctrl/⌘+S | **same** (global listener) | — (`NotebookShell.tsx:263-270`) |
| `docmanager:save-as` | Ctrl+Shift+S | missing | V |
| `apputils:activate-command-palette` | Ctrl+Shift+C | **different**: app-wide ⌘K search (mockup `#palette-trigger`, "Search everything"); does it list notebook commands? **unverified** | — |
| `toc:show-panel` | Ctrl+Shift+K | missing (no table of contents for a notebook; shot 32) | V |
| `application:toggle-left-area` / `toggle-right-area` | Ctrl+B / Ctrl+J | app has its own side panels; **unverified** | — |
| `documentsearch:end` | Esc | n/a | — |
| `apputils:print`, `display-shortcuts` (Ctrl+Shift+H, dialog) | | missing | V |

Key-binding entries in JL 4.6.5: 59 in `notebook-extension` (some are one command bound under two selectors); the full machine-readable lists are `/tmp/jlab-ux/shortcuts_all.txt` and `commands.json`. N7 adds `O` (toggle outputs of the selected cell).

## 4. Menus, toolbars, context menus, status bar

(From the live DOM, `menus.json`, shots `20`–`24`, `34`.)

**File:** New ▸ (Notebook, Console, …), New Launcher, Open from Path…, Open from URL…, Open Recent ▸, New View for Notebook, New Console for Notebook, Close Tab, Close and Shut Down Notebook…, Close All Tabs, Save Notebook (Ctrl+S), Save Notebook As…, Save All, Reload Notebook from Disk, Revert Notebook to Checkpoint…, Rename Notebook…, Duplicate Notebook, Download, Save and Export Notebook As ▸ (HTML, LaTeX, PDF, Markdown, …), Workspaces ▸, Print…, Log Out, Shut Down. N7 adds Trust Notebook, Open….
**Edit:** Undo / Redo (Ctrl+Z/Y), Undo Cell Operation (Z), Redo Cell Operation (Shift+Z), Cut/Copy/Paste Cell Below (+ Above, + and Replace), Delete Cell (D D), Select All Cells, Deselect All Cells, Move Cell Up/Down, Split Cell, Merge Selected Cells / Above / Below, Clear Cell Output, Clear Outputs of All Cells, Find…, Find and Replace…, Find Next/Previous, Go to Line…. N7 adds Edit Notebook Metadata.
**View:** Activate Command Palette, Appearance ▸, side panels (File Browser, Property Inspector, Sessions and Tabs, Table of Contents, Debugger, Extension Manager), Show Notifications, Show Log Console, Show Line Numbers (Shift+L), Match Brackets, Wrap Words, Collapse/Expand Selected/All Code and Outputs, Code Folding ▸, Render Side-by-Side (Shift+R), Text Editor Syntax Highlighting ▸.
**Run:** Run Selected Cell (Shift+Enter), Run Selected Cell and Insert Below (Alt+Enter), Run Selected Cell and Do not Advance (Ctrl+Enter), Run Selected Text or Current Line in Console, Run All Above Selected Cell, Run Selected Cell and All Below, Render All Markdown Cells, Run All Cells, Restart Kernel and Run All Cells…. N7 adds *Cell Type* ▸ (Code, Markdown, Raw).
**Kernel:** Interrupt Kernel (I I), Restart Kernel… (0 0), Restart Kernel and Clear Outputs of All Cells…, Restart Kernel and Run up to Selected Cell…, Restart Kernel and Run All Cells…, Restart Kernel and Debug…, Reconnect to Kernel, Shut Down Kernel, Shut Down All Kernels…, Change Kernel….
**Settings / Tabs / Help:** theme, language, autosave toggle, editor indentation / theme / font size, settings editor (Ctrl+,); tab navigation; about, licenses, keyboard shortcuts, kernel and library references.

**Notebook toolbar (observed, in order):** Save · Insert cell below · Cut · Copy · Paste · Run (and advance) · Interrupt · Restart · Restart and run all · cell-type select (Code / Markdown / Raw) · spacer · "Notebook" (open in Notebook 7) · Debugger · kernel name (click = switch kernel) · kernel status circle · "More commands" overflow.
**Cell toolbar (on the selected cell, top right):** Duplicate · Move up · Move down · Insert above · Insert below · Delete.
**Cell context menu** (right click on input, output, prompt or markdown; shots 21–23): Cut / Copy / Paste Cell, Copy / Cut Selected Text, Paste Text, Delete Cell, Split / Merge ×3, Create New View for Cell Output, Clear Cell Output, Enable Scrolling for Outputs, Undo / Redo Cell Operation, Restart Kernel…, New Console for Notebook, New Subshell Console, Show Contextual Help, Show Log Console. On an output also *Copy Output to Clipboard*; on rendered markdown *MathJax Copy LaTeX*, *MathJax Scale*, *Show Markdown Editor*.
**Status bar (observed):** running sessions count, kernel "Python 3 (ipykernel) | Idle/Busy", "Mode: Command|Edit", trusted shield, "Cell 2/10", "Ln 1, Col 1", "Spaces: 4", file name, notifications bell.
**Tab:** a ● in the tab title when there are unsaved changes (observed; `sample.ipynb [dirty]` after paste).

Our notebook has: toolbar *Run all / Interrupt / Restart / + Code / + Markdown / Clear outputs / "n of m code cells run" / kernel chip* (`Toolbar.tsx`, mockup `notebook.html:209-222`), cell tools *Run · Up · Down · Duplicate · Make a note · Delete* on the selected cell, status bar *kernel · env · agent-cell count · Cell n of N · Python version · Sandboxed* (`chrome.ts:115-134`, mockup `notebook.html:506-523`). **No menu bar, no context menu, no cell-type control, no table of contents, no search** are drawn in any of the 5 notebook mockups. The mockups draw one keyboard hint line (`notebook-dock.html:263`: "Ctrl+Enter runs the cell · Shift+Enter runs it and goes to the next · Tab accepts a completion · Esc leaves the cell").

## 5. Behaviours observed in JupyterLab 4.6.5 (and what ours does)

| # | Behaviour (observed) | Shot | Ours |
|---|---|---|---|
| B1 | A notebook with no kernelspec opens a modal "Select Kernel" (Python 3 / No Kernel / "Always start the preferred kernel") | `00` | different: no kernel choice; environment form instead (ADR-0050) |
| B2 | Modes: click editor → edit; click prompt → command, cell selected; Esc/Ctrl+M → command; Enter → edit | `30`,`31` | no modes (section 3) |
| B3 | Shift+↓ ×2 selects 3 cells, Shift+↑ shrinks, Shift+End selects to bottom, Ctrl+A all. **Esc does not clear a multi-selection** (stayed selected). After Ctrl+A, Shift+Home produced a single selected cell 0 — odd; **unverified** whether intended | `01`,`33` | missing |
| B4 | Shift+click on prompt selects a range; Ctrl+click replaces the selection (does not add) | `01` | missing |
| B5 | Shift+Enter in command mode: runs, selects next, stays in command mode. Shift+Enter in edit mode: same. At last cell: runs, adds a cell, **enters edit mode** in it. Empty cell: runs with no execution count | `03` | same except the new cell is also edited (ours: `NotebookShell.tsx:169-174`) |
| B6 | Ctrl+Enter keeps selection; Alt+Enter runs and adds a cell below in edit mode | — | Alt+Enter missing |
| B7 | Busy marker: while running the prompt reads `[*]:`, toolbar status circle is filled, status bar says "Busy"; afterwards `[n]:`. Execution count increments per run, starts at 1 per kernel | `06` | different by mockup: run state in words in the gutter (`GutterState`, `CellView.tsx:403-405`) |
| B8 | A cell edited after its last run gets an **orange bar and a dot before the count** ("•[30]:") | `16` | missing, though we know it (`row.ran`, dirty). K/V: needs a mark; the mockup has none → V |
| B9 | Output: stream, error (red traceback with coloured ANSI, "ZeroDivisionError … ---> 1 1/0"), DataFrame as a styled HTML table, matplotlib PNG, HTML (`<b>`), LaTeX display (Math) | `05`,`05b`,`07` | stream and error: same, **ANSI stripped, no colour** (`cellchrome.ts:108`); table: drawn as our table with "keep" actions; PNG: same; **HTML shown as source text** ("not rendered", `Outputs.tsx:80-90`); LaTeX/SVG/JPEG/JSON/Markdown/JavaScript outputs: "of a kind this build does not show" (`Outputs.tsx:91-96`) |
| B10 | 200 printed lines: output grows to 3400 px, not scrolled; "Enable Scrolling for Outputs" caps it at 312 px; `maxNumberOutputs` 50 then a "show more" control (schema) | `10` | our 1 MiB per stream cap with a counted dropped-bytes line (ADR-0044 §2); no scroll toggle |
| B11 | Output is shown **while the cell runs**: the 3-second loop's `0`, `1`, `2` appear one second apart (ipykernel iopub) — observed only as the busy state; line-by-line arrival is from protocol knowledge, **unverified in a screenshot** | `06` | outputs arrive when the cell ends: the worker answers one line per cell with `stdout`, `stderr`, images, result (`kernel.ts:230-262`, `kernel_worker.py` header) → no live print, no progress bars |
| B12 | `input()`: an inline text box appears in the output ("Your name?"), focused; typing + Enter continues; echo is kept in the output ("Your name? Ada") | `25` | **not supported**: `input()` raises EOFError (stdin is the null device, `kernel_worker.py:293-300`) |
| B13 | Interrupt: no dialog; cell ends with `KeyboardInterrupt` traceback | — | button works (ADR-0053); no key |
| B14 | Restart, Restart-and-run-all, Restart-and-clear: same dialog "Restart Kernel? / Do you want to restart the kernel of sample.ipynb? All variables will be lost. / Do not ask me again. / Cancel / Restart" | `08` | no dialog |
| B15 | Close and Shut Down Notebook: dialog "Shut down the notebook? Are you sure you want to close "sample.ipynb"?" Cancel / Ok | — | tab close asks only when unsaved (`NotebookShell.tsx:92-95`) |
| B16 | Cell operations: `c`,`v`,`v` pastes copies below, pasted cell becomes selected; `d d` deletes; `z` undoes the delete (cell back, active); `Shift+z` redoes; `x` then `v` moves a cell; `a`/`b` add (command mode kept); `m`/`y`/`r` change type; `1`..`6` only on markdown cells (code cell ignores them); `Shift+a/b` add a heading cell **and enter edit mode**; Shift+M merges selected (type of first cell); Ctrl+Backspace / Ctrl+Shift+M merge above / below; Ctrl+Shift+↑/↓ move; Ctrl+Shift+- splits at the cursor | — | all missing; our only cell operations are duplicate, move, delete, add |
| B17 | Cell copy/paste works **across notebooks** (copied a cell in sample.ipynb, pasted in other.ipynb; the target tab became dirty) | `28` | missing |
| B18 | Drag by the prompt reorders cells; `z` afterwards undoes the move | `26` | missing |
| B19 | Markdown: double click on rendered markdown enters edit (cell stays selected); Shift+Enter renders and moves on; **Esc leaves the source shown unrendered** (observed: not rendered after Esc). Math ($…$, $$…$$) renders with MathJax | `02`,`05` | double click edits (`CellView.tsx:539`); Esc renders again (better); **no math** (`ui/Markdown`); markdown edited in a plain `<textarea>`, not CodeMirror (`CellView.tsx:520-530`) |
| B20 | Markdown headings collapse with ←/→ in command mode (selecting a h1 and ← hid every cell under it); shot shows chevron on hover | `27` | missing |
| B21 | Click the thin bar left of the output collapses the output; the bar left of the input collapses the input; a placeholder remains | `09` | missing |
| B22 | Find (Ctrl+F): overlay top right with case / word / regex toggles, filters (selected cells, outputs), counter, previous / next, replace and Replace All (Ctrl+H); matches highlighted in code and markdown source | `15`,`16` | missing |
| B23 | Completion: with a 80 ms key delay `pd.Data` + Tab → list ("DataFrame", "class"); Enter inserts. Shift+Tab → signature tooltip with docstring. Ctrl+I → Contextual Help panel | `13`,`14`,`17` | completion from the kernel exists (jedi); no tooltip / help |
| B24 | Table of contents panel (Ctrl+Shift+K) lists headings, collapses, "run cells for this heading" | `32` | missing |
| B25 | Save: Ctrl+S saves and creates a checkpoint; autosave every 120 s (schema default); File ▸ Revert Notebook to Checkpoint… asks "Are you sure you want to revert the Notebook to checkpoint? This cannot be undone. The checkpoint was last updated at: …" Cancel / Revert; dirty ● on the tab | `29` | save by hand or by each run (ADR-0051, X); conflict card when the file changed outside; no checkpoints, no autosave, no revert |
| B26 | Trusted state: shield icon in the status bar; N7 has *Trust Notebook*. **Unverified live** (untrusted notebook not produced) | — | no notion of trust; outputs are rendered as text/PNG only, so no active content to trust |
| B27 | Kernel status: status bar "Python 3 (ipykernel) | Idle", toolbar circle; kernel survives closing the browser tab (session persists) | `24` | chip "kernel · Python · idle", idle shutdown after 30 min by default (ADR-0053), cell wall limit 120 s by default (ADR-0053; JL has none) |
| B28 | Windowing: `contentVisibility` default draws only visible cells; 4.6 keeps source of off-screen cells empty in the DOM (my first read found empty `src`) | — | read face is a highlighted `<pre>`; editors are mounted only for the cell being edited (`CellView.tsx:267-285`): cheap |
| B29 | A cell's toolbar appears only on the selected cell (`.jp-cell-toolbar` count 0 on others) | `30` | same (`CellView.tsx:417`) |
| B30 | Unsaved tab mark: ● replaces × in the tab | `28` | unsaved mark on the tab (ADR-0033 d.5) |

## 6. Gap table

Counts: **K 36 · V 22 · X 6** (every row is one gap; a row can cover a family of keys; K19 and K38 are "same" rows kept for completeness and are not counted).

### 6.1 K — behaviour only (buildable without a mockup)

| ID | Gap | Jupyter evidence | Ours | Mockup draws it? |
|---|---|---|---|---|
| K1 | Cell keyboard navigation: ↑ ↓ / K J move the selection between cells | §3.2, `01` | none; Tab only | the hint line does not mention it |
| K2 | Command-mode single keys on a focused cell, i.e. a mode-less equivalent: `A`, `B`, `D D`, `X`, `C`, `V`, `M`, `Y`, `R`, `Z`, `Shift+Z`, `Shift+A/B`, `Shift+M`, `1`–`6` | §3.3 | none (`CellView.tsx:381-399` handles Enter/Esc/run keys only) | no |
| K3 | Multi-cell selection (Shift+↑/↓/J/K, Shift+Home/End, Ctrl+A, Shift+click) and operations on the selection | B3, B4 | one selected key | no |
| K4 | Cell clipboard: cut / copy / paste above / below / replace, within and across notebooks, optionally the system clipboard (`useSystemClipboardForCells`) | B16, B17 | none | no |
| K5 | Undo / redo of cell operations (delete, move, paste, merge, split, type change, clear) | B16, B18 | none; text undo only in editor | no |
| K6 | Delete by key (`D D`) | §3.3 | button | no |
| K7 | Insert above (`A`) and insert below (`B`) by key; insert heading (`Shift+A/B`) | §3.3 | + Code / + Markdown below | no |
| K8 | Change cell type: code / markdown / raw / heading 1–6 | §3.3 | cannot change | no |
| K9 | Make a raw cell | §3.3 | "+" makes code or markdown only | no |
| K10 | Merge selected / above / below | §3.3 | none | no |
| K11 | Split at cursor (Ctrl+Shift+-) | §3.3 | none | no |
| K12 | Move cell by key (Ctrl+Shift+↑/↓) | §3.3 | arrow buttons | no |
| K13 | Alt+Enter: run and insert below | B6 | none | no |
| K14 | Run all above / run selected and all below (as commands) | §3.1 | Run all only | no |
| K15 | Interrupt `I I`, Restart `0 0` keys | §3.4 | buttons only | no |
| K16 | Ctrl+M as the second way out of an editor | §3.2 | Esc only | no |
| K17 | Tab indents (selection, line start) and Shift+Tab dedents in code cells | §3.5 | Tab leaves the cell; `indentMore` may be on Ctrl+] through the default keymap, **unverified** | the hint says "Tab accepts a completion", not "Tab indents" |
| K18 | Line numbers toggle (Shift+L); they are always on in ours | §3.3 | `python.ts:151` | mockup `.ln` numbers are in the read face |
| K19 | Shift+Enter at the last cell enters the new cell's editor (ours does) — **no gap**, listed for completeness | B5 | same | yes |
| K20 | Live output while a cell runs (stream, progress, partial results) | B11 | one batch per cell | the output area exists; ADR-0044 §"Alternatives" names the missing "streaming contract" |
| K21 | `input()` / stdin: the kernel must ask, the cell must wait, an answer must go back. (The element, an inline text box in the output, is V; the protocol is K.) | B12 | EOFError | no |
| K22 | ANSI colours in tracebacks and streams | B9 | stripped | `.nb-error` has no colour classes |
| K23 | Render HTML outputs (safely: sandboxed or sanitised) | B9 | shown as source text | the HTML shown as a table is drawn; the rest is not |
| K24 | Other rich output types: `text/latex`, `image/svg+xml`, `image/jpeg`, `application/json`, `text/markdown`; widgets are out of scope (**unverified** that anyone asked) | B9 | "of a kind this build does not show" | no |
| K25 | Math in markdown cells ($…$, $$…$$) | B19 | none | no |
| K26 | Markdown editing in CodeMirror (shared key behaviour, bold toggle) rather than a textarea | B19 | textarea | the mockup has a textarea? **unverified**; mockup reading of the source face not done for this |
| K27 | "Edited since last run" state shown on a cell (JL orange dot); we already hold what is needed (`row.ran`) | B8 | gutter words only | **unverified** whether `GutterState` covers it |
| K28 | Select all / deselect all as palette-style commands | §3.2 | none | no |
| K29 | Kernel history access (Alt+↑/↓) | §3.3 | none | no (JL off by default) |
| K30 | Toggle comment, select next occurrence, delete line in editor (confirm what CM default gives) | §3.5 | **unverified** | no |
| K31 | Notebook commands in the ⌘K palette (every command above) | JL palette lists all | **unverified** whether the palette lists notebook commands | the palette exists; its content is not drawn per command |
| K32 | Select current-running / last-run / modified cells | §3.1 | none | no |
| K33 | Copy output to clipboard (output context action) as a command | §4 | "Keep", "Make a note" only | no |
| K34 | Restart-and-run-all as a command (keys / palette) | §3.1 | none | no |
| K35 | `notebook:toggle-output-scrolling` as a setting applied to a long output (and a cap on rendered outputs, `maxNumberOutputs`) | B10 | 1 MiB cap only | no |
| K36 | Dirty cell tracking for "run all above" semantics: JL tracks the active cell; ours has `runToEnd` — what it does needs reading before a decision | — | `useRuns.ts` (`runToEnd`) **unverified** | no |
| K37 | Selection retention when the cell list changes (JL keeps the active cell after add / delete) | B16 | **unverified** | no |
| K38 | Cell focus after run when "advance: false": ours returns to the cell (good); keep | B5 | same | yes |

(K19 and K38 are "same" rows kept so nobody re-opens them; they do not count as gaps. **Real K gaps: 36.**)

### 6.2 V — needs a visual element no mockup draws (owner mockup page needed first, CLAUDE.md rule 1)

| ID | Gap | Jupyter element | Ours |
|---|---|---|---|
| V1 | Menu bar for the notebook (File / Edit / View / Run / Kernel), with the shortcut shown next to each item | §4 | none; the app has no menu bar, only ⌘K |
| V2 | Cell context menu (cut / copy / paste / delete / split / merge / clear output / scrolling / undo / restart / copy output) | §4, `21`–`23` | none |
| V3 | Cell-type selector (Code / Markdown / Raw) in the toolbar | §4, `24` | none |
| V4 | Toolbar: Cut / Copy / Paste, Restart and run all, Save | §4 | Save removed by ADR-0033 d.5 (X); the rest missing |
| V5 | Cell toolbar: "Insert above", "Insert below" | §4 | Run, Up, Down, Duplicate, Make a note, Delete |
| V6 | Restart / restart-and-run-all / restart-and-clear confirmation dialog with "do not ask again" | `08` | none |
| V7 | Close and shut down dialog | B15 | none |
| V8 | Find / replace overlay | `15`,`16` | none |
| V9 | Tooltip (Shift+Tab) and Contextual Help | `14`,`17` | none |
| V10 | Table of contents panel | `32` | none |
| V11 | Collapse input / output by clicking the left bars; "hidden" placeholder | `09` | none |
| V12 | Heading collapse chevrons, collapse/expand all headings | `27` | none |
| V13 | Output scrolling toggle and a scrolled output frame | `10` | none |
| V14 | Drag handle / drop marker for reordering cells | `26` | none |
| V15 | Stdin input box in an output | `25` | none |
| V16 | Edited-since-run marker (orange dot/bar) | `16` | none (K27 may be only copy) |
| V17 | Multi-selection look (all selected cells highlighted) | `33` | none |
| V18 | Mode indicator (command / edit bar colours, status item) | `30`,`31` | no modes; the mockup has none |
| V19 | Checkpoint revert dialog, Save As, Rename, Reload from disk, Download, Export as | B25, `29` | none (`notebook.save` revision-checked only) |
| V20 | Side-by-side render | `12` | none |
| V21 | Kernel menu items (reconnect, shut down, shut down all, change kernel) | §3.4 | none |
| V22 | Status items "Mode", "Ln, Col", "Spaces", trusted shield | `24` | different set (kernel, env, agent, Cell n of N, Python, Sandboxed) |

### 6.3 X — different on purpose, by an ADR

| ID | Difference | ADR | Note |
|---|---|---|---|
| X1 | Save only by hand (Ctrl/⌘+S) or by each run; no autosave interval, no checkpoints | ADR-0051 d.1–4 | Jupyter's autosave (120 s) and checkpoint revert are therefore not wanted unless the owner reopens it |
| X2 | No Save button; per-cell "Clear output" button removed | ADR-0033 d.5 | "Clear outputs" for all cells remains |
| X3 | One kernel per notebook, from the project environment; no kernel picker, no Change Kernel | ADR-0050, ADR-0062 d.9, ADR-0044 | JL B1 dialog is replaced by the "no environment" screen |
| X4 | Kernel is a local Python worker, not an IPython/ipykernel kernel: no `%magics`, no `!shell`, no `display()`, no `get_ipython()` (ADR-0044; **magics/display/shell not tested in ours**: the worker has no code path for them, `kernel_worker.py` `run_cell`) | ADR-0044 | A Jupyter user's first `%matplotlib inline`, `%timeit`, `!pip` or `display(df)` will fail. This is the biggest practical difference and it is **not marked K or V** because it is a kernel decision; the owner should decide whether it stays X |
| X5 | Run limits: 120 s wall per cell and 30 min idle shutdown by default, configurable per project | ADR-0053 | JL has neither |
| X6 | Cell is read-only highlighted text until Enter / double click; editors mount on demand | ADR-0033 d.5, ADR-0062 d.3 | |

### 6.4 Summary counts

| Class | Rows | Count |
|---|---|---|
| K (real behaviour gaps; K19 and K38 are "same" and excluded) | K1–K18, K20–K37 | **36** |
| V | V1–V22 | **22** |
| X | X1–X6 | **6** |

Note on K: families are counted as one row (e.g. K2 covers about 14 keys). Counted by key, of the 59 key-binding entries of `notebook-extension` (some are the same command with two selectors) our app has Shift+Enter, Ctrl+Enter, Enter and Esc; the rest are missing.

## 7. Where ours is better than JupyterLab

| Area | Ours | Evidence |
|---|---|---|
| **Provenance** | A run is tied to what ran: content hash of the source, environment and lock digest, files the run touched, who ran (person or agent) | ADR-0043, `runrecord.ts`, `RunMeta` (`CellView.tsx:597-607`), mockup `notebook.html:253-258` |
| **Environments** | A notebook starts from a managed project environment (pixi) with its digest in the status bar; "no environment" is a clear screen, not a kernel picker | ADR-0050, ADR-0061, `FirstEnvironment.tsx` |
| **Notes and references from a cell or an output** | "Make a note", "Make a note from this figure/table", "Make a reference" (typed anchors in the project) | ADR-0062 d.6, ADR-0063, `NoteDialog.tsx`, `ReferenceDialog.tsx` |
| **Kept artifacts** | A figure or table is kept as a file with a sidecar (hash, cell, run, environment) and the manuscript can say if it changed since | ADR-0062 d.7, `keeping.ts`, `useArtifacts.ts` |
| **Agent cells** | The agent proposes cells; they are marked, run only on the person's say, and each edit asks with a remembered choice | ADR-0052, `CellView.tsx:480-506`, `notebook-agent-confirm.html` |
| **Run state in words and not colour alone** | "ran ok / failed / cancelled / waiting" in text in the gutter with `aria-label` of the whole cell ("Code cell, run 3, failed") | `CellView.tsx:403-405`, mockup `notebook.html:433` |
| **Variables panel** | Names, types, summaries and a data preview, read without running the person's code | ADR-0062 d.2, `VariablesPanel.tsx` (JL has this only inside the debugger) |
| **Go to the failing line** | An error output has an action that opens the cell at the failing line | `Outputs.tsx:113-128`, `CellView.tsx` `goTo` |
| **Output budget** | The cap is explicit and measured: 1 MiB per stream with the dropped bytes said in the output | ADR-0044 §2, `kernel.ts:225-229` (JL silently trims at `maxNumberOutputs`) |
| **Save semantics** | What runs is always what is saved and on screen; a conflict stops the run with a card | ADR-0051 |
| **Kernel lifecycle** | Idle shutdown and per-cell limit are settings per project, and a stopped kernel is said in the notebook | ADR-0053 |
| **Keyboard access to a cell** | Every cell is one focus stop with a full spoken label; Tab never traps in an editor (Tab is left to the page when no completion is open); Esc always leaves | `CellView.tsx:373-399`, ADR-0062 d.3 (JL's Tab also inserts indentation; whether it can trap focus was not tested) |
| **Sandbox visible** | "Sandboxed" status for agent commands | mockup `notebook.html:520` |
| **Esc on markdown** | Esc renders the markdown again; JL leaves the source open | B19 (observed) |

## 8. Recommended order for the K items

Criterion: what a Jupyter user does in the first minutes. All of it is behaviour on the cell that already exists; none needs a new visual element except where marked.

1. **K20 live output** and **K21 stdin** (the protocol half). In the first five minutes someone runs `for … print; sleep` or `input()`; today the first shows nothing until the end and the second fails with EOFError. These need the worker protocol to stream (`kernel.ts:520-560`) — the largest K item; start with streaming, stdin after.
2. **K1 + K2 + K6 + K7 + K12 + K13** — navigation and edit keys in one handler on the focused cell: ↑ ↓ J K, `A`, `B`, `D D`, `Alt+Enter`, `Ctrl+Shift+↑/↓`. One `onKeyDown` on the cell section next to `CellView.tsx:381`, with the guard "only when the cell itself, not an editor or a field, has the focus" — the same guard Jupyter calls command mode. Needs `doc.add(after)` with *above* and the existing `move`/`remove`.
3. **K5 undo of cell operations** (`Z`, `Shift+Z`) before K6 ships: a one-key delete without undo loses cells. The document store (`document.ts:246-310`) needs a history of row lists; text edits stay with the editor.
4. **K8 + K9 change type** (`M`, `Y`, `R`, `1`–`6`) — needs raw cells to be creatable as well.
5. **K4 cell clipboard** (`X`, `C`, `V`, across notebooks through an in-app clipboard first; system clipboard second).
6. **K3 multi-selection** (Shift+↑/↓, Ctrl+A, Shift+click) and then **K10 / K11** merge and split on it.
7. **K17 Tab indent** — a Jupyter user's Tab inside a cell indents; ours leaves the cell. A single keymap change (`indentWithTab` when no completion is open) but it **changes the ADR-0062 d.3 rule that Tab leaves the cell**, so it needs the owner's decision first (the escape then is Esc).
8. **K15 / K16 / K18 / K28 / K30** small keys: `I I`, `0 0`, Ctrl+M, Shift+L, Ctrl+A, comment toggle.
9. **K22 ANSI colours, K23 safe HTML, K25 math, K24 other output types** — what a Jupyter notebook shows is mostly rich output; K23 needs a security decision (sandboxed iframe under the CSP) before building.
10. **K14 / K34 / K31** run-above / run-below / restart-and-run-all as commands, and listing all of them in ⌘K, which gives a keyboard-reachable home for everything the V items would later put in menus.
11. The rest (K26, K27, K29, K32, K33, K35).

V items stay behind the owner's mockup: the most requested by Jupyter users would be V3 (cell type), V4/V5 (cut/copy/paste, insert above/below), V6 (restart confirmation), V2 (context menu) and V8 (find).

## 9. Not verified

- Our app was not run; all "ours" statuses are from code. The CodeMirror default keymap's effect (comment toggle, delete line, Tab indentation) in our editor is **unverified**.
- Notebook 7's own UI was not driven; its extras are from its schemas.
- Shift+Home after select-all behaved oddly in JL (B3); not investigated.
- Line-by-line live streaming in JL (B11) was inferred from the busy state and from the protocol; no frame series was captured.
- The trusted / untrusted notebook behaviour (B26) was not exercised.
- Autosave (120 s) and checkpoints are from the schema and the revert dialog; no timing test was run.
- Screenshots `12-side-by-side.png`, `34`, `35`, `20-menu-*` were taken but not analysed beyond the menu texts above.
- `docs/decisions/0044` may have changed after the amendments of 2026-11-04 on the host Python; the reading above is of the main text plus `kernel_worker.py` header.
