# Group 3: notebooks, kernels, environments, runs

Read in full: ADR 0042, 0043, 0044, 0048 to 0053, 0061, 0062, 0064; ADR-0013 d.10, 12, 13, 16 (and d.14 and its status lines); both Jupyter inventories. Parts cited: 0033, 0037, 0046, 0060 section 4a/4b and Q1, 0066; `identity.md`. Not read in full: 0063, 0065, 0067 (notebook lines only).
The app was not run. "Built" means the code is there, not that I saw it work.

Paths: `N/` = `packages/workbench-app/src/renderer/views/notebook/`, `E/` = `.../views/environments/`, `S/` = `.../views/settings/`, `R/` = `packages/workbench-app/src/renderer/`, `W/` = `packages/workbench-server/src/`, `M/` = `docs/design/mockups/`, `D/` = `docs/decisions/`.

## 1. Features in force that reach the screen

### 1a. Opening, saving, files

| # | Id | What the person can do or see | State | Place in the records | Mockup | Need |
|---|---|---|---|---|---|---|
| 1 | 0050 d.1 | Notebooks opens on the last notebook worked on | Partly: tabs and the shown one come back (`N/useNotebook.ts:94-107`), under one browser key (`N/tabs.ts:7`), not one per project as 0050 "What this implies" says. ADR says "not built": stale | Notebooks | none | daily |
| 2 | 0050 d.2 | No last notebook but an environment: a blank notebook opens | Not built: opens the first of the list, or "Add a .ipynb file to the project" (`N/NotebookShell.tsx:673`) | Notebooks | none | rare |
| 3 | 0050 d.3, 0061 d.3 | No environment: the create-environment screen instead of the cells, with Not now | Built (`N/FirstEnvironment.tsx`), but only when a notebook is open (`N/NotebookShell.tsx:106`): a project with no notebook never offers it here | Notebooks, main area | `notebook-first-use` | rare |
| 4 | 0051 d.1 | Save by hand with Ctrl/Cmd+S, unsaved mark on the tab, question on close | Built (`N/NotebookShell.tsx` `onKeyDown`, `N/OpenNotebooks.tsx:78`). There is no Save button by decision (0033 d.5) | Key and tab mark | `notebook` | daily |
| 5 | 0051 d.2 to 4 | Each run saves first; if it cannot, it does not run and the conflict card appears; outputs are saved at the end | Built (`N/useRuns.ts:138`, `:83`) | Card above the cells | conflict card shared | daily, unseen |
| 6 | 0060 4a | A notebook shown read only in Files, with "Open in Notebooks" (asks, with Remember) | Not built: `ipynb` opens as text (`R/viewers/index.ts:119`), no match for "Open in Notebooks" | Files toolbar, tree and tab menus; remembered choices in Settings | none | weekly |
| 7 | 0013 d.10 | "Open in JupyterLab" on the same file, for widgets and rich outputs | Not built: no match for `jupyterlab` outside comments | A file action (0060 L197); no place in the notebook | none | rare |

### 1b. Cells and keyboard (0064)

| # | Id | What | State | Place | Mockup | Need |
|---|---|---|---|---|---|---|
| 8 | 0064 d.1 | Command and edit mode, arrows, A B, D D, X C V, Z, M Y R, 1 to 6, merge, split, move, multi-selection, undo of cell operations, clipboard across notebooks | Built (`N/keys.ts:62-103`, `N/cellops.ts`, `N/history.ts`, `N/clipboard.ts`) | Keys only. No button, menu or list says they exist | `notebook-keys` | daily |
| 9 | 0062 d.5, 0064 | Ctrl+Enter, Shift+Enter, Alt+Enter; a selection runs in order | Built (`N/CellView.tsx:496-500`, `N/NotebookShell.tsx` `runCell`) | Keys | `notebook-dock` hint | daily |
| 10 | 0064 d.1 | Run all, Restart and run all, Restart and clear outputs, Clear outputs, + Code, + Markdown | Built (`N/Toolbar.tsx`) | Toolbar | `notebook`, `notebook-keys` | daily |
| 11 | 0064 d.1 | Run all above, Run all below ("run variants (run all, above, below, ...)", `D/0064:19`) | Not built: no match for run above/below in `N/` | Cell context menu of `M/context-menus.html:556-557` and `identity.md:231`; the ADR names none | `context-menus` | weekly |
| 12 | 0064 impl. | Collapse headings (arrows, chevron), hide outputs (O), side by side (Shift+R), line numbers (Shift+L) | Built (`N/collapse.ts`, `N/sidebyside.ts`) | In the cell | `notebook-keys` | weekly |
| 13 | 0062 d.3, 0064 d.2 | Completion from the kernel, Tab completes or indents, Shift+Tab dedents | Built (`N/CodeEditor.tsx`, `W/methods.ts:2384`) | Editor popup | `notebook-dock` | daily |
| 14 | 0064 d.2 | Shift+Tab shows signature and help | Not built ("Not built: Shift+Tab's inspector", `D/0064:5`) | Popup; no mockup | none | daily for a Jupyter user |
| 15 | 0064 impl. | System clipboard for cells | Not built (same line; `N/clipboard.ts`) | No visible element | none | rare |
| 16 | 0064 impl. | Scroll a long output (Shift+O) | Not built, "out of scope and not taken" | No place | none | weekly |
| 17 | 0064 cons. | Cell toolbar, context menu, notebook menus, queue of cells, stale-output mark, diff between runs (`D/0064:30`): "proposed to the owner as mockup pages" | Cell toolbar built; the rest not. Not decided features yet | No place decided | context menu only | weekly |
| 18 | identity.md:231 | Cell and output context menu: Run, Run above/below, Clear output, Keep, Link to claim, Copy as image/data, Ask the agent (Explain, Fix error) | Not built: no `ContextMenu` use in `N/` | Context menu | `context-menus:542` | weekly |

### 1c. Outputs and what is kept

| # | Id | What | State | Place | Mockup | Need |
|---|---|---|---|---|---|---|
| 19 | 0064 d.3, d.4 | Output while the cell runs, progress bars, ANSI colour, Markdown, LaTeX, SVG, PNG, tables | Built (`N/outputflow.ts`, `N/ansi.ts`, `N/Outputs.tsx:86-140`). JPEG and JSON are not drawn (no match) | Under the cell | `notebook-output` | daily |
| 20 | 0064 d.4 | Arbitrary HTML and JavaScript output | Not built, "waits for a CSP and sandbox decision"; shown as text with a note | Under the cell | none | weekly |
| 21 | 0064 d.3 | `input()` and `getpass()` field in the cell | Built (`N/StdinField.tsx`) | In the cell | `notebook-output` | rare |
| 22 | 0043, 0044 | An error names the cell line, with Go to line | Built (`N/Outputs.tsx`, `One`) | In the output | `notebook` | daily |
| 23 | 0044 d.2 | The 1 MiB cut of a stream says how many bytes were dropped | Built (`W/kernel_worker.py`; the words not checked) | Last line of the output | none | rare |
| 24 | 0062 d.6 | Make a note from a cell, figure or table (dialog with tags) | Built (`N/NoteDialog.tsx`) | Cell toolbar; row under each figure/table | `notebook-note-artifact` | weekly |
| 25 | 0062 d.7 | Keep as artifact, with hash, run and "changed since kept" | Built (`N/Outputs.tsx` `Captured`, `Kept`) | Group under the output | `notebook-note-artifact` | weekly |
| 26 | 0062 d.8, 0063 | Make a reference from a kept figure or table | Built (`N/ReferenceDialog.tsx`); unavailable until kept | Row under the output | `notebook-note-artifact` | weekly |
| 27 | 0043 | Files a run wrote, offered as "Outputs captured", each with Keep (`fit-params.json`) | Partly: written files are listed (row 29); only figures and tables can be kept | Same group | `notebook` | weekly |
| 28 | 0033 d.3, 0043 | Claim that uses a kept output; "Link output to claim" | Not built ("Used by claim: not recorded", `N/Outputs.tsx` `Kept`) | Kept group; context menu | `notebook`, `context-menus` | weekly |

### 1d. Run record (provenance)

| # | Id | What | State | Place | Mockup | Need |
|---|---|---|---|---|---|---|
| 29 | 0043 note 2026-12-18 | Files the run read and wrote | Built (`N/CellView.tsx:177-203`) | Line under every run cell | `notebook-run-files` (draft, not reviewed) | audit |
| 30 | 0043, 0044 | Wall, CPU, peak memory of the cell | Built (`N/CellView.tsx:171`; `W/server.ts` run.done). All-records F2 and 0043 "Not checked" are stale on this | Same line, and time in the gutter | `notebook` | weekly (time), audit (rest) |
| 31 | 0043, 0061 d.4 | Environment of the run with its lock digest, `unpinned`, `host toolchain only` | Partly: only the environment name is stored (`N/runrecord.ts:48-53`); no digest, no match for `unpinned`. The chip's title always says "No scientific environment ... host toolchain only", also for a real pixi environment (`N/CellView.tsx:158`, `N/KernelCard.tsx:53`): false text | Chip under the cell | `notebook` | audit |
| 32 | 0043 | Run number and link to the run | Not built: always "Run not recorded" (`N/CellView.tsx:136`) | Badge under the cell | `notebook` | audit |
| 33 | 0033 amend. | For an agent cell, the session and run that wrote it | Not built | No place | none | audit |
| 34 | 0042 d.1 to 4 | A run without a verified environment or posture is blocked or failed, with its reason | Partly: only in `packages/compute`; notebook cells do not go through it. No screen | No place decided | none | audit |

### 1e. Kernel and long runs

| # | Id | What | State | Place | Mockup | Need |
|---|---|---|---|---|---|---|
| 35 | 0053 d.2 | Interrupt and Restart | Built twice: toolbar and Kernel card (`N/Toolbar.tsx`, `N/KernelCard.tsx:112-138`), plus I I and 0 0 | Toolbar, side panel | `notebook` | daily |
| 36 | 0064 impl. | Restart asks, with "Do not ask me again"; the plain Restart buttons act at once | Built (`N/restart.ts`) | Dialog | `notebook-keys` | weekly |
| 37 | 0061 d.4 | Kernel card: state, environment, lockfile, Python, sandbox, started | Partly: "Started" always "Not reported" (`N/KernelCard.tsx:106`) | Side panel, under the list | `notebook` | rare |
| 38 | 0053 d.1 | An idle kernel stops; "the notebook says so in words" | Partly: it stops (`W/kernel.ts:312-318`); nothing tells the view, which says "Idle" whether or not a process exists (`N/chrome.ts` `kernelState`). The ADR says d.1 is built: wrong on this half | No place decided | none | weekly |
| 39 | 0053 d.5, d.6 | Idle time and cell time limit per project, refused outside the range | Built and applied (`S/NotebookKernel.tsx`, `W/server.ts:524-538`). All-records F3 lists it as unbuilt: wrong | Settings, Tools and packages | `settings-tools` | rare |
| 40 | 0053 d.4, 0043 | Jobs: a run of hours outside the cell, with state, deadline, grace, harvest, open outputs | Not built: an empty card (`N/JobsCard.tsx`) | Card in the notebook side panel | `notebook` | rare, vital then |
| 41 | 0053 d.4, d.5 | Choose the deadline when a job starts | Not built. No mockup and no entry point ("Start as a job") | No place decided | none | rare |
| 42 | 0053 d.5 | Default deadline and grace of a job | Partly: stored, live fields in Settings, used by nothing (no reader outside `W/settings.ts`) | Settings, Tools and packages | `settings-tools` | rare |
| 43 | 0013 d.10 | R and Julia kernels | Not built; required package is `ipykernel` only (`W/environments.ts:153`); Settings draws IRkernel and IJulia rows (`S/Tools.tsx:47-52`) | Tools list | `settings-tools` | depends on the field |

### 1f. Variables and the agent

| # | Id | What | State | Place | Mockup | Need |
|---|---|---|---|---|---|---|
| 44 | 0062 d.1, d.2 | Variables: names, type, summary, first rows | Built (`N/VariablesPanel.tsx`) | Dock, first tab | `notebook-dock` | daily |
| 45 | 0062 d.1 | Ask the agent about this notebook and cell | Built (`N/NotebookDock.tsx` `NotebookAgent`) | Dock, Agent | `notebook-dock` | daily |
| 46 | 0033 d.2, 0044 | A cell the agent wrote is marked and waits, with Run, Edit, Discard | Built (`N/CellView.tsx:609-637`) | In the cell; count on the tab and in the status bar | `notebook` | daily |
| 47 | 0052 d.1 to 3, 0046 | The agent asks before an edit or a run, showing the code or the change; Don't ask again for this notebook, project or everywhere | Built, with the diff (`R/views/agent/DialogRemember.tsx:74-126`). 0052's status "not built" is stale | Dock, Agent | `notebook-agent-confirm` | daily |
| 48 | 0052 d.4 | See and forget remembered permissions, restart included | Built (`S/NotebookPermissions.tsx`) | Settings, Tools and packages | `settings-tools` | rare |
| 49 | 0062 d.1 | Review and Claim tabs of the dock | Not built: two empty tabs (`N/NotebookDock.tsx`) | Dock | rail in `notebook` | none until B1/E1 |

### 1g. Environments

| # | Id | What | State | Place | Mockup | Need |
|---|---|---|---|---|---|---|
| 50 | 0048 d.2, 0061 d.3 | Create the environment: name, packages, search, default, confirm, progress | Built (`E/EnvironmentForm.tsx`) | Notebook, first use | `notebook-first-use` | once per project |
| 51 | 0061 d.4 | List environments; Python, lock digest, packages, filter | Built (`E/EnvironmentsShell.tsx`) | Environments screen | `environments` | rare |
| 52 | 0061 "Adding" | Search conda-forge and add a package after confirming | Built (`E/FoundPackages.tsx`) | Environments, Packages. No way in from a failed import in a cell | `environments-add` | weekly |
| 53 | 0062 d.9 | Make another environment; choose the default | Built (`E/EnvironmentsShell.tsx:144, 350-369`) | Environments | `environments-new` | rare |
| 54 | 0061 table | Check for updates, More actions, Lockfile tab, Runs tab | Not built (`E/EnvironmentsShell.tsx:372-404`) | Environments | `environments` | rare / audit |
| 55 | 0061 table, 0013 d.14 | The agent proposes a missing package or an environment; accept or reject | Not built (`E/EnvironmentsShell.tsx:517-526`) | "Needs your attention" column | `environments` | weekly once it exists |
| 56 | 0048 d.1, 0066 s.10 | The app offers to install pixi | Not built: Install drawn unavailable (`R/views/startup/readiness.ts:55-60`) | Welcome | `welcome-ready` | once, and blocks the rest |
| 57 | 0061 cons. | Without pixi the screen says so and looks again on focus | Built (`E/EnvironmentForm.tsx:65`) | Form | `notebook-first-use` | once |
| 58 | 0013 d.12 | Julia and other package channels, PyPI, CRAN | Not built in the environment form or search (conda-forge only). The switches in Settings are not read by `W/environments.ts`, which names conda-forge itself (`:361`, `:507`) | Settings, Package sources | `settings-tools` | depends |

### 1h. Shared: tasks, sandbox, status

| # | Id | What | State | Place | Mockup | Need |
|---|---|---|---|---|---|---|
| 59 | 0013 d.16 | Environment installs, notebook runs and jobs are tasks in one list, with progress and cancel | Not built for this group: no `tasks` use in `W/environments.ts`; status bar button "The list is not yet available" (`R/ui/StatusBar.tsx`) | Tasks panel | no panel page named | weekly |
| 60 | 0013 d.16 | Needs you, done, failed: centre, toast, system notification | Not built (`S/Notifications.tsx:56,65`) | Notification centre | `notifications` | weekly |
| 61 | 0042 amend., 0044 | "Environment only, no OS sandbox" is said where the kernel is chosen | Built (`N/KernelCard.tsx:85-91`, `N/chrome.ts`) | Kernel card, status bar | `notebook-first-use` | rare, but required |
| 62 | 0062, chrome | Status bar: kernel, environment and digest, agent cells not run, cell n of N, Python, sandbox | Built (`N/chrome.ts` `notebookStatus`). "Go to cell" is drawn disabled and no ADR here decides it | Status bar | `notebook` | glance |

**Count (62): built 32, partly 7 (1, 27, 31, 34, 37, 38, 42), not built 23.** Row 17 is a list of proposals, counted as not built.

## 2. Overridden

| Earlier | Replaced by | What survives |
|---|---|---|
| 0013 d.10, `jupyter_server` runs the kernels | 0044 d.1, 0064 d.3 (bridge to ipykernel) | `.ipynb`; own view as the everyday one; one agent only; the file is the only truth; "JupyterLab one click away"; R and Julia as intent. Nobody has retired the last two |
| 0013 d.12, first run makes a small base environment | 0048 d.2, 0050 (nothing is made until the person asks) | pixi, conda-forge, no root, app data folder |
| 0013 d.13, agent processes run in an OS sandbox or do not run | 0042 amendment 2026-11-02 ("no OS isolation layer is required for now", L57-58) | See contradiction C3 |
| 0044 d.1 to d.6 (own executor, host Python, opt-in) | 0061 d.2, 0064 d.3 | One kernel per notebook, cells in order, namespace kept, stream cap with dropped bytes said, use per cell, boundaries said and not implied, a run never writes the file (0051 d.5) |
| 0044 d.7, idle 300 s | 0053 d.1, 30 min, 1 min to 6 h | Idle kernels stop; next run is a fresh namespace |
| 0048 "conda", Miniconda | 0048 amendment, 0061: pixi | Nothing bundled, conda-forge by default, the person confirms |
| 0049 table of unavailable controls | 0061 d.3 | The screen, its copy and regions |
| 0062 d.3, Tab leaves the cell | 0064 d.2 | Kernel completion; Escape or Ctrl+M leaves |
| 0062 d.4, no Monaco in cells | 0060 Q1, 0066 s.1 | The cell stays a cell: run keys, height, completion |
| 0062 d.8, 0043 "Make a reference" unavailable | 0063 | Needs the output kept first |
| 0033 d.2, agent cell buttons unavailable | 0052, 0044 amendment | The mark and the three buttons, now live |
| 0066 section 2, notebook items "stay out" | 0066 amendment 2026-12-10 | Nothing: all are first-version work |

`all-records.md` corrections: F2's wall, CPU and memory are built; F3's kernel limits and the 0052 confirmation are built. It misses: 0053 d.1 "says so in words", the job start entry (41), run above/below (11), 0050 d.1/d.2, JupyterLab (7), pixi install (56, only in v1-close T2.4), environment tabs, updates and agent package proposals (54, 55), R/Julia (43), stored lock digest (31).

## 3. Contradictions

| # | Quotes | Which prevails |
|---|---|---|
| C1 | "nothing else opens until an environment exists" (`D/0050:13-14`, owner) against "*Not now* shows the notebook, whose runs say there is no environment" (`D/0061:13`; button already in 0049 L25) | Later record: 0061. It is the friendlier one. But 0061 says it *builds* 0050 and does not say it changes it: worth one line from the owner |
| C2 | "the app never downloads pixi" (`D/0061:11`) against "pixi is fetched on first use after the person confirms (ADR-0061)" (`D/0066:68`), and 0066 L113 "corrected 2026-12-08: the application never fetches pixi". 0048 d.1 has the installer offer it "pinned by URL and sha256" | **Owner must decide.** Latest text says never; Welcome draws "Install..." and v1-close T2.4 still lists the fetch. Without it a researcher needs a terminal, against 0066 L28 ("nothing in it ... needs a terminal") |
| C3 | "If the sandbox cannot be set up, agent execution is refused" (`D/0013:445`) against "no OS isolation layer is required for now" (`D/0042:57-58`) | 0042 prevails for commands in an environment. The header of 0013 does not say d.13 is amended. `packages/harness/src/compute-tools.ts:61` still defaults to the refusing `RuntimeSandbox`. Owner: does it hold for what the *agent* runs too? |
| C4 | "Commands and kernels run isolated" (`R/views/startup/readiness.ts:69`, `M/welcome.html:182`) against "The kernel is **not** sandboxed" (`D/0044:35`) and the Kernel card | 0044/0042. The Welcome text is false for kernels; `notebook.html` also still draws "Sandboxed" |
| C5 | "A project's `pixi.toml` and `pixi.lock` define its environments" (`D/0013:444`; mockup "Defined by pixi.toml in this project") against "a pixi project in the app's data folder" (`D/0061:11`) | 0061. Cost to state: an environment does not travel with the project, though 0048 L33-35 speaks of sharing between machines |
| C6 | "Keeps everything" and "every notebook default shortcut" (`D/0064:19, 23`) against no Save button and no per-cell Clear output (`D/0033:33`) | 0064 d.5 lets differences stand "by an ADR (the inventory's X list)": both are in it (X1, X2). But the reason for X2 is only that the mockup lacked them. A cell menu with Clear output (`context-menus`) solves it |
| C7 | 0 0 asks before restarting; "the toolbar's and the side panel's Restart still act at once ... a separate decision" (`D/0064:5`) | **Owner must decide.** The key is safe, the one-click button loses all variables |
| C8 | 0050 title and d.1 "Opening the app with a notebook ... opens by default" against 0037 d.1-2 "Launch shows the Welcome screen ... Nothing is opened on its own" | No conflict if 0050 is read as "on entering Notebooks". Say so in 0050 |
| C9 | A job is a card in the notebook (`D/0043:30`) against "One task list ... notebook runs and remote jobs" (`D/0013:392-405`) | Not settled by any record. One lane, seen from two places, or two lists |
| C10 | 0052 "not built", 0050 "not built", 0053 "Implementation: none", 0043 "Not checked: wall, CPU" | Stale headers; the code prevails |

## 4. Incomplete

1. **Jobs** (0053 d.4): no way to start one, no cancel, no failed state, no place for the deadline field, no word on whether a job sees the variables of the notebook (it is another process, so it does not), no trace in the cell it came from. 0053 leaves open whether it reuses `packages/compute`. `all-records` F2 does not say it needs a mockup; it does.
2. **Kernel stopped by idle** (0053 d.1): no text, no place, no event.
3. **Shift+Tab help** (0064 d.2): no mockup, no fallback when the kernel is busy.
4. **Open in JupyterLab** (0013 d.10): no place in the notebook, no install step for JupyterLab, no server to serve it now that `jupyter_server` is gone. Owner: keep or retire. It is the only answer the records have for ipywidgets.
5. **HTML output** (0064 d.4): waits for a security decision nobody owns. Plotly, bokeh and styled tables depend on it.
6. **Environments**: no delete, no rename, no remove package, no update, no export; an install has no cancel and is not a task (create and add are the only methods, `W/methods.ts:2351-2375`). No rule for a package missing in a cell (`ModuleNotFoundError`), the moment it is needed.
7. **Agent asks for a package** (0061 table): no record type, no place beyond a column of another screen.
8. **One default per project**: no record lets one notebook use another environment, though the mockup's Runs tab and `julia-ode` "asked for by" a notebook suppose it.
9. **Run record**: no screen for a run, though the badge is a link (`identity.md:95`) and Environments has a Runs tab. What a click opens is undecided.
10. **Discoverability of keys**: no record gives the 41 commands of `keys.ts` a visible list. The only hint line drawn is in `notebook-dock.html:263`. The palette (0066) is unbuilt and no record says it lists notebook commands.

## 5. Pressure on shared surfaces

| Surface | Added by these records | Count |
|---|---|---|
| Activity bar | Notebooks, Environments (`R/ui/ActivityBar.tsx:34-36`) | 2 of 7 plus Settings |
| Side panel, Notebooks | list, Kernel card (5 facts, 2 buttons), Jobs card | 3 blocks |
| Side panel, Environments | list, disk use | 2 |
| Toolbar | Run all, Interrupt, Restart, Restart and run all, Restart and clear, + Code, + Markdown, Clear outputs, "n of m run", kernel chip | 8 buttons, 2 readings |
| Cell toolbar | Run, Up, Down, Duplicate, Make a note, Delete | 6 |
| Under one run cell | run badge, environment chip, usage, files, out-actions (2), captured rows with Keep, kept row | up to 7 rows |
| Dock tabs | Variables, Agent, Review, Claim | 4, of which 2 are empty |
| Environment tabs | Packages, Lockfile, Runs, plus the attention column | 3 + 1, of which 3 are empty |
| Status bar | kernel, environment, agent cells, cell n of N, Python, sandbox, tasks | 7 |
| Notifications | environment install, notebook run, job, agent asks, agent package proposal | 5 kinds |
| Settings | Notebook kernel (4 fields), Remembered permissions, Kernels rows (3), Package sources (4 and mirror), Environments link; later: remembered workspaces (0060 4b), Permissions and sandbox | 7 blocks, 5 of them in "Tools and packages" |
| Welcome | pixi line, sandbox line | 2 |
| Context menus | cell and output: 9 items and a submenu of 2 (unbuilt); Files: Open in Notebooks, Open in JupyterLab | 1 menu + 2 items |
| Dialogs | restart (3 wordings), leave, note, reference, agent run, agent edit, create environment, add package; later: start job, open in workspace | 8 + 2 |

The environment name appears in 5 places at once (chip, Kernel card, status bar, each run cell, each kept output); Interrupt/Restart in 2 plus keys.

## 6. What can be merged or hidden, and what must not

### Same thing under two names
- **Kernel, environment, sandbox, Python, lockfile** are one fact, "where this notebook runs". One control in the notebook header (state, environment, Restart, Interrupt, details in a popover, "Manage environments") can replace the Kernel card, the chip and 4 status items.
- **Jobs card, Tasks list, "n running", notification centre**: one list; the notebook shows only its own.
- **Captured, Keep as artifact, Make a reference**: a reference needs a kept output, so "Make a reference" can keep it in the same step. This changes the order in 0063 and the unavailable state, so it needs a line in a record.
- **Environment form** in the notebook and in Environments is already one component.
- **Review and Claim** tabs: empty here until the ledger and the review sidecar exist. 0062 d.1 decides the four tabs; hiding empty ones needs an amendment, and CLAUDE.md rule 1 ("Nothing is omitted") the owner's word.
- **Run record**: keep time and state visible; the badge, environment, CPU, memory and files can fold into one "Run details" line. 0043 decides that they are drawn, not that they are always open. Its reason must survive: "Without them a result cannot be traced to its inputs, which is the reason the notebook is in this application" (`D/0043:105`).
- **Settings**: kernel limits and remembered permissions sit under "Tools and packages", with TeX and GROBID. A "Notebooks and environments" section would hold them. 0053 d.5 fixes only "per project in Settings".

### Environments: an activity or a place?
**No record decides that Environments is an activity.** What they say:
- 0061 d.4 and 0062 d.9 decide a "screen" and its "panel", and 0048 L40-41 "`environments.html` covers the Environments screen"; none names the activity bar.
- The activity comes from `docs/design/identity.md:164` and the mockups' rail. The code has both: rail entry (`R/ui/ActivityBar.tsx:36`) and a row in the Settings list (`S/SettingsShell.tsx:20`).
- The records point to the notebook as owner: a workspace has "its own tools around a format, for example kernel, runs and environment for notebooks" (`D/0060:191`). Need is rare: "the usual case is one environment. Extra environments exist for people who want to compare versions" (`D/0048:24`). It is created from the notebook (0050 d.3).
- 0013 d.14 gives Settings the "system-wide tools ... kernels"; `settings-tools.html` separates them: "Packages for a particular project live in its environments".
- **So:** taking it off the rail breaks no ADR. It needs the owner's word on the mockups and `identity.md:164`. Best fit with the text: opened from the notebook's kernel control, and kept as a page in Settings. It must keep: list, create, make default, packages, add, digest.

### Jupyter: what must stay
Rule: "Nothing a Jupyter user has is removed to make room for what we add" (`D/0064:23`). "The keyboard always leaves a cell with Escape ... so the keyboard is never trapped" (`D/0064:20`). 0064 does **not** list what must be visible; the split below is my reading of JupyterLab's default toolbar (inventory section 4) and of explicit sentences in the records.

**Must stay directly visible**
1. The cell source and its outputs, as they arrive, in order, without a click.
2. Execution count, and running / done / failed / not run, on each cell (in words, not colour alone).
3. Run for the selected cell; Run all; Interrupt while something runs; Restart. JupyterLab's toolbar also shows Insert and Restart and run all (ours does too), and Save, Cut, Copy, Paste and cell type (ours never has: keys only).
4. Kernel state (idle, busy, stopped) and where it runs.
5. Which cell is selected or edited, and a multi-selection.
6. The unsaved mark on the tab.
7. The `input()` field while a cell asks; the error with its line.
8. The marks that something is hidden: "a line *Show output · N outputs hidden* stands for them", "a collapsed heading shows a chevron (always)" (`D/0064:5`), and the dropped-bytes line, "A silent truncation is not allowed" (`D/0044:26`).
9. Ours, not Jupyter's, but required: the agent's cell marked and never run by a selection (`D/0062:15`); "The UI must say so where the kernel is chosen" that a cell has the user's rights (`D/0044:66-67`); a stopped idle kernel "says so in words" (`D/0053:18-19`); a save conflict (0051 d.3).

**Must stay reachable (key, menu or fold is enough)**
1. Every key in `N/keys.ts`: move and extend selection, select all, insert above/below, insert heading, delete, undo/redo, cut/copy/paste above/below, type code/markdown/raw, heading 1 to 6, merge three ways, move, line numbers, interrupt, restart, hide outputs, collapse and expand one or all headings, side by side. Also in the editor: the three run keys, split, Tab, Shift+Tab, Ctrl+M and Escape, Ctrl+S. No simplification may rebind them.
2. Restart and clear outputs, Clear outputs, Duplicate, Move, Delete, line-number switch.
3. Magics, `!shell`, `display()`, live output, `input()`: kernel behaviour, no screen cost.
4. Not yet there, owed by 0064 d.1/d.2: run above, run below, Shift+Tab help. Inventory gaps never decided: find and replace (V8), table of contents (V10), output scrolling (V13), drag to reorder (V14), rename and export (V19), stale mark (V16), notebook commands in the palette (K31).

**Consequence:** a shorter toolbar is allowed only if what leaves it lands in a menu that shows the key. The cell context menu of `context-menus.html` is already the owner's pattern for that and is unbuilt; its list lacks insert, cut/copy/paste, type, merge and split.

### Other things the records say must not be hidden
- "an element drawn unavailable is information; an absent element is a lie" (`D/0043:44-45`). Against this, `D/0060:221` and others leave place to the mockup, so folding needs the owner's word, not only a design change.
- "Reading a notebook never asks" (`D/0052:25`); the confirmation "shows what it asks for" (L17); a remembered choice "can be undone" (L24).
- Environment creation: "Nothing is installed without their confirmation" (`D/0048:22`).
- "It is never called a sandbox" (`D/0042:65`).
