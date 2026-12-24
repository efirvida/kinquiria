# Group 1: shell, settings, start-up, scope

ADRs read in full: 0013, 0015, 0025, 0037, 0055, 0059, 0065, 0066, 0067, 0069, the index, `identity.md`. Cited parts read: 0024, 0047, 0060, 0061.
Paths: `R/` = `packages/workbench-app/src/renderer/`, `M/` = `packages/workbench-app/src/main/`, `S/` = `packages/workbench-server/src/`, `H/` = `packages/harness/`. `0013:128` = line 128 of that ADR; `identity:164` = that line of identity.md.
Evidence is from reading code only. Nothing was run. "no match" = a text search of `packages/` (tests excluded) found nothing.
**Scope rule in force:** ADR-0066's list of "what stays out" (0066:30-45) is no longer an exclusion list. "`0.1.0` is tagged only when every accepted record of this folder is implemented" (0066:136). So every "not built" row below is v1 work.

## 0. ADR-0013, decision by decision

| D | Subject | Changed later by | State today |
|---|---|---|---|
| 1 | Electron shell: windows, menus, dialogs, updates | 0065 d.2 (zoom through main), 0060 U6 (`shell.openPath`) | Partly: no updates (no match for `autoUpdater`), no menu bar (`M/main.ts:73`), no native context menu |
| 2 | Server in a utility process, Pi behind a driver | none | Built (`S/utility-entry.ts`) |
| 3 | UI talks to the orchestrator; trace, dialogs | 0029 (grounded turns), 0045 (ACP, not wired) | Built (`S/agent.ts:104-175` uses the real `SdkDriver`; 0013:9 "Not built: a real SDK session" is stale) |
| 4 | Agent writes are proposals | 0052 (notebook edits and runs ask instead), 0046 (show the diff), 0033/0034/0035 (say what is not built) | Partly: manuscript only |
| 5 | LaTeX editor, context menu, build, PDF, grammar | 0060 + 0066 settlement 1 (Monaco replaces CodeMirror); 0066 amendments (Tectonic/latexmk, LTeX+ in v1); 0071 (auto build). Survives: menu contents, "insert, never type by hand", texlab, SyncTeX | Partly: texlab only as a settings row (`R/views/settings/Tools.tsx:35`); SyncTeX unavailable (`R/viewers/manuscript/PdfPane.tsx:35`) |
| 6 | Ledger values as macros | 0068 (names, one generated file for every reference kind). Survives: values are generated, `.tex` compiles without the app | Built per 0068 (`S/kq-values.ts`); not audited further here |
| 7 | Review sidecar | 0034 narrows; not replaced | Not built (`R/viewers/manuscript/ManuscriptViewer.tsx:307,315`) |
| 8 | One notes system, maps, Engram bridge | 0024 (Engram is the agents' memory, not a bridge); 0030 (tags); 0063 (note = reference); 0067 d.4 (`.kinquiria/notes/`) | Partly |
| 9 | Library, vocabulary, discovery, bibliometrics | 0038 (vocabulary belongs to the library), 0040 (no versions), 0030 d.10 (moved again by 0038), 0031, 0054 | Partly; other groups |
| 10 | Notebooks on `jupyter_server`; "Open in JupyterLab" | 0044, 0061, 0064 (own worker + ipykernel). *Open in JupyterLab* is **not** withdrawn: 0060:197 repeats it | JupyterLab: no match for an action |
| 11 | Viewers as plugins | 0060 (formats + viewers + slots), 0032 (processors) | Core built; domain viewers not |
| 12 | pixi toolchains, R, Julia, TeX, permission card | 0061 (app never downloads pixi; environments are the person's), 0066 amendments (Tectonic). `jupyter_server` base environment is dead | Partly |
| 13 | Sandbox for agent processes | 0042/0044/0061: notebook kernel is explicitly unsandboxed ("Environment only, no OS sandbox") | Partly: probe only (`S/readiness.ts:56`), grants through `H/extensions/compute.js`; no settings page |
| 14 | Settings: two levels, secrets one | 0065 d.1 (third kind: personal only) | Partly |
| 15 | One visualization layer, 4 engines | 0060/0072 (ECharts for CSV charts too) | Partly: no `echarts` import, no `kepler`, no `three` in `packages/`; 0031 dashboard is drawn without ECharts |
| 16 | Tasks, notifications | none. 0055 d.4 records the item as disabled | Not built, except `tasks.list` and the count |
| 17 | One agent, research/code sessions | 0026, 0059, 0029 (third choice: grounded), literature sessions (`S/agent.ts:920`) | Partly: a code session is bound to no repository (`R/views/agent/NewSessionMenu.tsx`: "A code session is not bound to one") |
| 18 | Named libraries, path editor | 0025 S5 (saves to `project.yaml`, **not** `libraries.json`), 0066 L115 already folded in | Built, except *Show in file manager* (`R/views/library/LibraryManager.tsx:115`) and drag |
| 19 | Folder import | 0036 (part), 0055 d.2, 0058 (Documents to review) | Partly: online DOI switch unavailable (`R/views/library/FolderImport.tsx:115`) |
| 20 | Works with no model, degrades with no network | none | Built |
| 21 | Model routing and providers | 23, 26, 27, 28 refine it | Partly: see 3.6 (code process) |
| 22-28 | | see next table | |

### Audit of decisions 22 to 28 (never audited before)

| D | Verdict | Evidence |
|---|---|---|
| 22 Replace key in the row, Remove inside the key box | **Built as written** | `R/views/settings/Sources.tsx:275` (Replace/Set key), `:399-406` (Remove key inside box). Extra gap: *Save and test* in the box is unavailable (`:388`) although the row's *Test* works |
| 23 Only connected providers are listed | **Built** | `R/views/settings/Providers.tsx:93`. A provider in error is still listed, which is right |
| 24 Hide/show panels | **Built, but the hidden dock is no longer what the text says.** Text: "a hidden dock leaves a 28 px strip at its edge with *Show dock*" (0013:357). Code: a 44 px rail with one icon per dock tab (`R/ui/panels.ts:22`, `R/ui/PanelToggles.tsx:84`); the *Show dock* button remains only when the dock has no tabs. The nearest record is 0062 d.1 ("collapses to a rail"); 0013 has no correction. Ctrl+B, Ctrl+J, activity re-press: built (`R/ui/Splitter.tsx:93`, `R/ui/ActivityBar.tsx:66`) |
| 25 Side-panel order Libraries, Vocabulary, Discover, Saved searches | **Order built, with an extra section.** The app and mockups put **Imports > Documents to review** between Vocabulary and Discover (`R/views/library/LibrarySwitcher.tsx:354`). d.25 does not know it; 0056-0058 presuppose it but no record places it |
| 26 Provider list from the catalog | **Built** | `R/views/settings/Providers.tsx:348-376`. Still marked "Status: Proposed" in the text (0013:359) |
| 27 Provider plugins | **Built in full** (find, install, found on this machine, folder, remove) | `R/views/settings/ProviderPlugins.tsx`, `S/plugins.ts`, `packages/driver/src/packages.ts:24` (`npm --ignore-scripts`). Needs an `npm` on the machine: a packaged install without npm is not verified. all-records G7 and 0066:41 list it as unbuilt: **wrong** |
| 28 Two folders; nothing read from another agent | **Folders built** (`H/src/app-folders.ts`). **Two leaks**, see 3.6 and 3.7 |

## 1. Features in force that reach the screen

State: **B** built, **P** partly, **N** not built. "Freq." is my judgement.

### Shell

| # | Id | What the person can do or see | State, evidence | Where | Mockup | Freq. |
|---|---|---|---|---|---|---|
| 1 | 0013 d.16-17, identity:164 | Switch activity: Agent, Files, Library, Maps and notes, Notebooks, Ledger, Environments, Settings | B `R/ui/ActivityBar.tsx:12` | Activity bar | every page | daily |
| 2 | 0013 d.24 | Hide, show and resize side panel and dock | B (see audit) | Activity bar, dock head, Ctrl+B/J | none draws it | daily |
| 3 | identity:169 | Command palette: files, claims, references, actions and agent prompts in one search | N `R/ui/TitleBar.tsx:64` | Title bar, Ctrl+K | trigger only; **no page draws the open palette** | daily |
| 4 | 0013 d.16 | Notification center: Needs you / Running / Earlier; badge counts only what needs you | N `R/ui/TitleBar.tsx:70` | Title bar bell | `notifications.html` | daily |
| 5 | 0013 d.16 | Toasts: done closes itself, failed stays | N no match for a toast component | Corner of main area | `notifications.html` | daily |
| 6 | 0013 d.16 | OS notification when the window is unfocused | N no match for `Notification(` | OS | `notifications.html` | weekly |
| 7 | 0013 d.16 | Tasks drawer: all long work, progress, cancel, retry, log, open result | N, count only `R/ui/StatusBar.tsx:158`; `tasks.list` serves 5 kinds (folder import, full texts, enrichment, embedding, managed tool) `S/methods.ts:367-530`. Builds, runs, subagents and environment installs are not in it | Status bar item opens a drawer | `notifications.html` | daily |
| 8 | identity:168 | Status bar: build, grammar, kernel, environment, sandbox, "each clickable" | P: text shown; kernel/environment/sandbox mostly dead buttons `R/ui/StatusBar.tsx:98-184` | Status bar | every page | daily |
| 9 | identity:98 | Sandbox indicator Sandboxed / Limited / Off | P "Sandbox: not reported" `R/ui/StatusBar.tsx:183` | Status bar | every page | audit |
| 10 | identity:170, 0065 | Theme System/Light/Dark | B `R/ui/ThemeMenu.tsx` | Title bar **and** Settings > Appearance | both | rare |
| 11 | 0013 d.5, identity:199-234 | Right-click on 11 surfaces | P: 4 of 11 (LaTeX editor `R/viewers/manuscript/contextMenu.ts`, file tree `R/views/files/treeMenu.ts`, reader, map node/canvas). None for library reference, note in a list, claim, notebook cell, agent message, review card, editor tab | Context menu | `context-menus.html` | daily |
| 12 | identity:240 | Selection, pointer and modal rules (corner Close, no Esc) | B `R/ui/Modal.tsx:8` | everywhere | `styleguide.html` | daily |
| 13 | 0013 d.1 | App updates: check, install | N `R/views/startup/Welcome.tsx:125`; no match for `autoUpdater` | Welcome status bar; Tools "Check for updates"; no main record of how | `welcome.html` (label only) | rare |
| 14 | 0065 open item 1 | About: version, licences (0069 d.3 needs third-party notices shown) | N row dead `R/views/settings/SettingsShell.tsx:25` | Settings > About | none | rare |
| 15 | 0060 S8 | Closing with unsaved text asks | B `R/App.tsx:236-275` | Dialog | `files-close-unsaved.html` | weekly |

### Start-up

| # | Id | What | State | Where | Mockup | Freq. |
|---|---|---|---|---|---|---|
| 16 | 0037 | Opens on Welcome; recent projects, last first; Clear list | B `R/views/startup/controller.ts`, `Welcome.tsx:81-99` | Welcome | `welcome.html` | daily |
| 17 | 0037 d.5 | Switch project, new project, open folder | B `R/views/startup/StartupDialog.tsx` | Title bar, dialog | `startup.html` | weekly |
| 18 | 0066 s.5, T2.4 | "Getting ready" list: provider, pixi, sandbox, TeX, search model | P: findings shown, every action button and every link disabled (`Welcome.tsx:177,190`) | Welcome | `welcome-ready.html` (agent draft) | rare |
| 19 | 0066 2nd amendment | LaTeX found, or a proposal to install one | B in Settings (`R/views/settings/Latex.tsx`); TinyTeX drawn unavailable (`:276`) | Settings; `start-latex.html` draws a start step | `settings-latex.html`, `start-latex.html` | rare |
| 20 | 0067 d.8 | Migrate an old project once, with confirmation, resume, undo | B `R/views/startup/Migrate.tsx` | Dialog | `startup-migrate.html` | rare (owner only) |
| 21 | identity:172 | Start page of an empty project: composer, example questions by discipline, six workflows, drop zone | P: questions fill the box, but Send, attach, model, thinking, drop, new file, rename and **all six workflows** are dead (`R/views/startup/Start.tsx:109-315`) | Main area | `start.html` | rare (first day), but it is the first impression |

### Settings

| # | Id | What | State | Where | Mockup | Freq. |
|---|---|---|---|---|---|---|
| 22 | 0013 d.14, 0065 d.1 | Defaults for all projects / this project (overrides), "overridden" tag, reset | B `SettingsShell.tsx:117-144`. **Opens on "This project"** (`:35`) | Settings | all but 3 pages | rare |
| 23 | 0013 d.21, 23 | Connected providers: state, test, refresh, edit, disconnect | B `Providers.tsx:72` | Models | `settings-models.html` | rare |
| 24 | 0013 d.21, 26 | Connect a provider: key, subscription, local, compatible | B; subscription labelled "Not yet verified" (`:409`) | Models > Connect | `settings-providers.html` | rare |
| 25 | 0013 d.27 | Provider plugins | B | same page | same | rare |
| 26 | 0013 d.21 | Model and thinking for 12 kinds of work | B `R/views/settings/Models.tsx:150` | Models | `settings-models.html` | rare |
| 27 | 0013 d.14 | Thinking ceiling | B `:194` | Models | same | rare |
| 28 | 0013 d.14, 0012 | Blind panels: members, size | P: editor and size unavailable (`:251,403`) | Models | same | rare |
| 29 | mockup only | Usage this month, tokens and cost | N `:301`; no ADR in this group decides it | Models | same | weekly |
| 30 | 0013 d.14, 22 | Source keys (8 providers): set, replace, remove, test | B `Sources.tsx` | Data sources | `settings-sources.html` | rare |
| 31 | 0066 s.6 | OpenAlex works without a key and says so | B in settings copy ("works without a key" `Sources.tsx:264`). See 3.4 | Data sources | same | rare |
| 32 | 0013 d.14 | Contact e-mail for polite access | B, consumed `S/server.ts:306` | Data sources | same | rare |
| 33 | 0013 d.14, 0032 | GROBID and other processors: install, route | N `Sources.tsx:497`, `Tools.tsx:57` | Data sources **and** Tools (twice) | both | rare |
| 34 | mockup only | External connectors (MCP servers) | N `Sources.tsx:515`; 0013:608 says workbench tools are "not MCP" | Data sources | `settings-sources.html` | rare |
| 35 | 0013 d.14 | Tools inventory: 13 rows, state, version, install, remove, disk use | N `settings.tools` = `notAvailable` (`S/methods.ts:1550`); rows are constants (`Tools.tsx:11`) | Tools and packages | `settings-tools.html` | rare |
| 36 | 0013 d.12, 0013:556 | Package sources (4 switches) and mirror | **Saved but nothing reads them** (keys only in `S/settings.ts`, `S/methods.ts`) | Tools | same | rare |
| 37 | 0053 | Kernel limits: idle, cell, job, grace | P: idle and cell applied (`S/server.ts:527-528`); the two job values saved, unused (no jobs) | Tools | same | rare |
| 38 | 0052 | Remembered notebook permissions, forget | B `NotebookPermissions.tsx` | Tools | same | rare |
| 39 | 0013 d.9, 0018 | Search index: coverage, rebuild; meaning search: download with consent | B; *Remove* model unavailable (`Tools.tsx:376`) | Tools | same | rare |
| 40 | 0013 d.13, 14 | Permissions and sandbox: state, network allowlist, file access, confirmations (4 locked) | N dead row `SettingsShell.tsx:21` | Settings | `settings.html` | audit |
| 41 | 0066, 0069 | LaTeX environment, Tectonic, LTeX+, language, dictionary | B `Latex.tsx`, `Grammar.tsx` | Editor and LaTeX | `settings-latex.html` | rare |
| 42 | 0065 | Theme, interface size (5 steps, Ctrl +/-/0), editor font 10-32, 11 schemes, preview, reset | B `R/views/settings/Appearance.tsx` | Appearance | `settings-appearance.html` | rare |
| 43 | 0065 d.4 | Diff gutter by shape (bar, dot, triangle); narrow layout at 130-150 % | N (0065:251-252) | editor; shell | none | rare |
| 44 | 0065 d.7 | Bring your own scheme; high-contrast interface | undecided, not a feature yet | none | none | rare |
| 45 | 0013 d.16 | Notification settings: 5 events x 4 channels, quiet hours, only mine, long task | **Saved but no notification exists** (`Notifications.tsx:56,65`; no reader outside settings) | Notifications | `settings-notifications.html` | rare |
| 46 | 0024 d.5-6 | See, edit, delete the agent's memory; see when it is off | N no match in `R/` for memory or Engram | **no place decided** | none | audit |
| 47 | 0025 d.1, d.3 | Edit the project's description: title, field, languages, conventions, tool order | N; "needs a mockup" (0025:5,100). `project.viewers.set` exists with no caller in `R/` | **no place decided** | none | rare |
| 48 | 0060 4b | "Open in ... / always" choice and its reset in settings | not verified (group of 0060) | dialog + settings | not checked | rare |
| 49 | 0009, 0013 d.18 | Share per library "recorded, not enforced" | B `R/views/library/ResolutionPathEditor.tsx:43,74` | Libraries tab | `library-manager.html` | audit |

### Agent, work and evidence decided in 0013

| # | Id | What | State | Where | Mockup | Freq. |
|---|---|---|---|---|---|---|
| 50 | d.3, d.17 | Conversation, trace in plain words, session list by kind | B `R/views/agent/` | Agent | `agent.html` | daily |
| 51 | d.17 | Code session on a chosen repository | P: kind exists, no repository (`NewSessionMenu.tsx`), runs in the research folder (`S/agent.ts:144`) | Agent > New session | `agent.html` | weekly |
| 52 | d.17, 0059 | Grounding chip: which project knowledge the session has | P "not reported" `SessionView.tsx:142` | Session head | `agent.html` | audit |
| 53 | d.17 (0013:567) | "Which model did which part", in a detail view on request | N no match for such a view | **no place decided** ("a detail view") | none | audit |
| 54 | d.4 | Proposal card Accept / Reject / Discuss, the same in every view | P: manuscript only | main view, dock | `agent.html`, `files*.html` | daily |
| 55 | d.17, identity:167 | The agent about *this* object, from any view | P: Agent dock tab drawn in 10 docks; dead in Files (`R/views/files/DockAgent.tsx`), Library reference, vocabulary (4 docks); live in Discover, grounded dock not verified | Dock | all | daily |
| 56 | d.14 | Agent proposes a missing package or a setting | N (0061 table) | Environments | `environments.html` | weekly |
| 57 | d.10, 0060:197 | Open in JupyterLab | N no match for the action | notebook / file action; exact place not decided | none | weekly |
| 58 | d.12 | R and Julia kernels | N rows only (`Tools.tsx:48-51`) | Environments, Tools | `settings-tools.html` | weekly (for R users) |
| 59 | d.8, d.11 | Domain viewers: meshes, molecules, FITS, HDF5/NetCDF; Kepler maps with base-map provider | N `Tools.tsx:63-84` | Files viewer + Tools > Viewers; tiles provider in "Data sources" (not in its mockup) | `settings-tools.html` rows | weekly for some fields, never for others |
| 60 | d.9 | Any chart: expand, export SVG/PNG/PDF/CSV with its *n* | P: expand and SVG on vocabulary map (`VocabularyMap.tsx:598`), JSON for networks (`BibliometricsNetwork.tsx:243`); no uniform export found | each chart | `library-chart.html` | weekly |
| 61 | d.9 | Export a network to VOSviewer | P: library and agent tool have it (`packages/library/src/vosviewer.ts`), no match in `R/` | network view; place not decided | none checked | rare |
| 62 | d.9 | Saved map snapshot "Save as canvas" | N `VocabularyMap.tsx:851` | Vocabulary map | `vocabulary-map.html` | rare |
| 63 | d.19 | Import: online DOI look-up switch | N `FolderImport.tsx:115` "needs a network grant, and this build has none", while `imports.lookupDoi` and enrichment by DOI are built: reason looks stale (not run) | Import tab | `folder-import.html` | weekly |
| 64 | d.18 | Every import asks for the destination library | P: the side panel's *Import a .bib file* goes to the first writable library without asking (`LibrarySwitcher.tsx:172`) | add menu | `library.html` | weekly |
| 65 | d.7 | Comments, threads, suggesting | N (group of 0034) | dock | `files-manuscript-review.html` (draft) | weekly |
| 66 | d.8 | "Notes on this" on every object; note to draft claim; backlinks | P (`R/views/map/NotePane.tsx`); on a reference N (`ReferenceDetail.tsx:241`, reason "no server method" though `references.create` exists: `S/methods.ts:2453`) | every detail pane | several | weekly |
| 67 | 0067 d.4 | List, read, edit notes; make one | B, but no delete, no rename (0067:97) | Maps and notes | `map-notes.html` (draft) | daily |
| 68 | 0067 d.7 | The app's folder never appears in Files | B `S/application-folder.ts` | Files | none needed | (invisible) |
| 69 | 0067 Negative | Warn that copying without hidden folders loses library and notes, "where a person exports or shares a project" | N; no export or share of a project is decided anywhere in this group | **no place, no feature** | none | rare |
| 70 | 0067 Negative | A folder of the person's papers with readable names | explicitly "Not decided here" (0067:63) | none | none | weekly wish |

Totals for the 68 rows that are features (44 and 70 are undecided wishes): **26 built, 15 partly, 24 not built, 2 saved but with no effect (36, 45), 1 not verified (48)**.

0015 adds nothing to the screen. 0055 adds nothing; it explains two conditional controls. 0069 adds only the notices of row 14.

## 2. Overridden

| Replaced | By | What survives |
|---|---|---|
| 0013 d.5 "CodeMirror 6" | 0060 Q1, 0066 settlement 1: Monaco | Menu contents, build, grammar, SyncTeX |
| 0013 d.5 context menu "native Electron (`Menu.popup`)" | **no record.** Code uses one HTML menu (`R/ui/ContextMenu.tsx`) | see 3.1 |
| 0013 d.6 `gs-values.tex`, `\gsval` | 0068 `\kq...` | Generated files only; `.tex` compiles without the app. `context-menus.html` and identity:205 still say `\gsval` |
| 0013 d.8 Engram "bridge" for notes | 0024 | Notes are files; "nothing in the notes system depends on it". The two-way note import/"share with code agents" is dropped |
| 0013 d.8 notes under `notes/` | 0067 d.4 | One Markdown file per note, now in `.kinquiria/notes/` and only edited through the app |
| 0013 d.9 versioned/unstable taxonomy; project vocabulary (0030 d.10) | 0040, 0038 | Review queue, change log, a person confirms |
| 0013 d.10 `jupyter_server` | 0044, 0061, 0064 | `.ipynb`, file on disk is the truth, *Open in JupyterLab* |
| 0013 d.12 app installs pixi environments with a base one | 0061 ("the app never downloads pixi"), 0048 | conda-forge, lock digest, R/Julia/TeX as intent |
| 0013 d.12 TeX inside pixi | 0066 amendments: detect, then Tectonic | |
| 0013 d.14 two levels | 0065 d.1 | Two levels for the rest; `appearance.*` personal only |
| 0013 d.18 `libraries.json` | 0025 S5: `project.yaml` | Editor unchanged for the person |
| 0013 d.21 provider list and select | d.23, d.26, d.27 | Four ways to connect |
| 0013 d.24 28 px strip | 0062 d.1 "rail" (in words); code | Ctrl+J, *Hide dock* |
| 0013 d.25 first text, tab strip Keywords/Map | its own amendments; 0041 | Four vocabulary rows |
| 0013 d.27 first text ("full path", global Pi) | its revision (npm registry, own folder); d.28 | Both ways of adding remain on screen |
| 0025 d.1, d.3 | 0067 d.2, d.5 | `project.yaml` is still the one source; the schema |
| 0066 decision 1-3 freeze and "what stays out" | 0066 amendment 2026-12-10 | The 9-step journey is the first acceptance; honest unavailable state |
| 0066 amendment points 1-2 (Tectonic default) | 0066 second amendment (detect first) | Consent before any fetch |
| 0065 d.4 "Install copies the scheme into `~/.kinquiria/themes`" | its own deviation 1: a setting | *Install/Remove* are only show/hide |
| identity:164 activity "Manuscripts" | 0060 S8 (owner 2026-11-03) | Mockups still draw it on every page checked (library, agent, files, map, notebook, ledger) |
| 0055 d.4 Tasks item disabled "in every view" | will fall when 0013 d.16 is built | |

## 3. Contradictions

1. **Context menus: native or ours.** "a right-click opens a native Electron context menu (`Menu.popup`)" (0013:128) and "Native menus" (identity:205). Code: `R/ui/ContextMenu.tsx` is HTML and used by Files, manuscript and reader; the map has a second copy (`R/views/map/ContextMenu.tsx`). 0066:40 and all-records H2 still count native menus as work. No later record allows HTML. **Owner must decide**; recommendation: keep the one HTML component, because rows carry a reason for being unavailable and code samples that a native menu cannot show, and remove "native" from the work list.
2. **How much a menu shows.** "Items that do not apply are hidden, not greyed, unless greying explains something" (identity:214) versus CLAUDE.md rule 1 and 0066:45 ("Every element of these that a mockup draws stays drawn in the unavailable state. Nothing is removed from a screen."). Applied to menus, this gives long menus of dead rows: in the editor's selection menu 12 of the rows below *Format* have no action (`contextMenu.ts`, from "Link to claim…" down). This is a main source of the overload the owner reports. The rule is also about *building*, not about the *design*. **Owner must decide** whether the simplification may hide what is not built; identity.md's rule does not settle it, since "not built" is not "does not apply".
3. **Interface scale.** "from 90 % to 150 %" (identity:248) versus "85, 100, 115, 130, 150" (0065:41). 0065 prevails (later, and built). Fix the text. Same for the code size 13.5/21 (identity:67) versus 14/21 (0065:51), and "The PDF preview stays white in both themes" (identity:54) versus 0071 (pages follow the theme): later prevails.
4. **OpenAlex without a key.** "a missing key is a refusal" (0047 d.1) versus "The request goes unsigned ... ADR-0047 d.1 is not applied in the first version" (0066:64). 0066 prevails for v1. But since its amendment says v1 needs *every* record implemented (0066:136) while settlements stand "where no later record says otherwise" (0066:139), 0047 d.1 can never be implemented before v1. No owner decision needed; say so in 0047.
5. **pixi.** "pixi is fetched on first use after the person confirms" (0066:68) versus "corrected 2026-12-08: the application never fetches pixi, ADR-0061 only looks for it" (0066:113) and "the app never downloads pixi" (0061 d.1). The correction prevails. Yet Welcome still offers *Install…* with the reason "fetching pixi after you confirm" (`R/views/startup/readiness.ts:56-59`), and v1-close T2.4 still asks for the fetch. Real cost: **the journey "needs no terminal" (0066:28) but pixi must be installed by hand**. **Owner must decide**: fetch pixi like Tectonic, or drop "no terminal".
6. **Is the code process independent of the person's Pi?** "started with `GENTLE_PI_AGENT_HOME` ... The user's gentle-pi configuration in `~/.pi` is not used inside the app" (0013:345-348). Code: no match for `GENTLE_PI_AGENT_HOME` or `subagents.json`; `H/src/delegation/code.ts:99,157` needs an env variable `GS_GENTLE_PI`, runs the `pi` on `PATH` with the whole environment. So the five "Code" rows of the routing table do not reach gentle-pi's subagents as decided. d.21/d.28 prevail; the code is behind them. No owner decision, but the screen promises more than happens.
7. **"Reads nothing from any other agent"** (0013:363) versus the *Claude Code* plugin, whose already signed-in account is connected **by itself** at start (`S/providers.ts:507-512`, `connectAmbient`). d.27 allows the plugin; no record allows connecting without a press ("explicit" is the rule in 0013:318). **Owner must decide** (one press or automatic).
8. **Two addresses for one key (likely a defect).** Settings writes `<config>/secrets/credentials.json` (`S/server.ts:281`); the agent's tools read `<config>/credentials.json` (`H/extensions/discovery.js:11`, `discover.js:15`, `grounding.js:16`), and nothing found sets `KINQUIRIA_CREDENTIALS`. By reading, a source key typed in Settings does not reach the agent's own searches in a session. Not run.
9. **Home of a thing.** 0013 d.14 puts viewers, GROBID, TeX and kernels under system tools; 0066 and `settings-latex.html` give TeX and LTeX+ their own page, built; `settings-tools.html` still lists both, dead, with *Remove* buttons. A person sees Tectonic "Not yet available" in Tools and installed in Editor and LaTeX. Later record prevails; the Tools rows are stale.
10. **Activity order and Ledger.** identity:164 and mockups list 9 entries, code 8. 0060 prevails; the mockups are what is wrong, and only the owner edits them.
11. **Status lines.** 0013's header says "Accepted" while d.26, 27, 28 say "Status: Proposed" (0013:359-363). README calls every record accepted. Built and in use; the inner marks are stale. README row 0052 "not built" and row 0050 "not built" contradict the code (`S/notebook-permissions.ts`, `R/views/notebook/FirstEnvironment.tsx`; not audited further).
12. **0059.** "says 'not reported'" while a *grounded* research session has its own scope control (`SessionView.tsx:88`). Two different "grounding" ideas share one word; see 6.

**all-records.md is wrong or incomplete here:** G7/0066 list provider plugins and G8 lists subscription sign-in as unbuilt: both have code (d.27 complete; sign-in built but unverified). H2 omits: Permissions and sandbox page, About page, Tools inventory, package sources with no effect, Usage, panel editor, Start page workflows, *Open in JupyterLab*, R/Julia kernels, domain viewers and Kepler (0013 d.11, 15), VOSviewer export, "which model did which part". C8 covers memory; H3 the descriptor. No unit covers the code process of d.21 (3.6).

## 4. Incomplete

| Feature | Missing |
|---|---|
| Command palette (3) | No record beyond one line in identity:169 and `0013:173`; no mockup of the open state, scopes, ranking, empty state |
| Notifications (4-7) | Which existing work becomes a task (builds, runs, subagents, installs); history length; what "Later" does; where a center opens on Welcome (the bell is drawn there too) |
| Updates (13) | Source, channel, consent, what an AppImage/deb does. Only a label in a status bar |
| About (14) | No page. 0069 d.3 needs a place for licence notices |
| Agent memory (46) | No place, no entry, no mockup |
| Project description (47) | No place, no entry. Title rename exists as a dead pencil in Start only (`Start.tsx:184`); a non-empty project has nowhere to be renamed |
| "What did the agent use" detail (53) | "shown in a detail view on request": no view named |
| Permissions page (40) | Kernel is unsandboxed by decision (0061 d.4), so the page's "Isolated, per grants" is true only of agent commands. Text must say it |
| Settings with no effect (36, 37 jobs, 45) | They are saved and look alive. Neither built nor marked unavailable: the least honest state of the app |
| Start workflows (21) | No record says what each does; a mockup alone decides it. Four have an existing destination (Discover, Import, Notebooks, Files); *Reproduce a result* has none, "journal template" has no feature behind it |
| Welcome checklist (18) | Settings cannot open without a project, so provider, TeX and model cannot be set up there |
| Narrow window (43) | 0065 states a minimum and designs nothing; at 150 % a laptop has 960 px for side panel, main and dock |
| Migration (20) | No end date; after the owner's projects it serves nobody |
| Copy/share a project (69) | A warning is demanded for a feature nobody decided |

## 5. Pressure on shared surfaces

| Surface | Today | When all of this group is in force |
|---|---|---|
| Activity bar | 8 entries (7 + Settings) | 8. No record here adds one. Mockups draw 9 |
| Title bar | mark, project, search, bell, theme = 5 controls | same, but 2 of 5 become real |
| Side panel, Library | 5 sections: Libraries, Vocabulary (4 rows), Imports, Discover, Saved searches | same + document kinds under each library |
| Views strip, Library | 4 fixed tabs (References, Bibliometrics, Libraries, Import) + PDFs | same |
| Dock tabs | **15 different tabs** over 11 docks: Agent, Review, Claim, Reference, Result, Keyword, Connection, Theme, Proposal, Document, Annotations, Variables, Build, Proposals, Comments. *Agent* in 11; *Review* and *Claim* in 10 of them and, of those 20 tabs, only the Ledger's *Claim* does something | same |
| Status bar | up to 5 fixed items (connection, kernel, environment, tasks, sandbox) + 1 to 4 per view | build and grammar add 2: about 9 in the manuscript |
| Settings | 9 side rows, 2 dead (Permissions, About), 1 leaves Settings (Environments); 7 pages + 1 subpage; about 25 titled sections | + Permissions (4 sections), About, processors and routing (0032), agent memory, project description, "Open in" reset (0060), publisher profiles (0070, not checked): **12 to 14 rows** if each gets one |
| Notifications | 5 events x 4 channels = 20 switches + quiet hours + 2 | same, plus watching the literature (0020 d.6) |
| Start/Welcome | Welcome: 5 checklist lines, 2 actions, recents. Start: 5 questions, 6 filters, 6 workflows, composer, drop zone, 3 links | + LaTeX step |
| Context menus | 4 built, about 45 rows, many dead | 11 surfaces + multi-selection; the mockup page draws about 150 rows |
| Shortcuts owned by the shell | Ctrl+B, J, +, -, 0 | + Ctrl+K |

## 6. What can be merged or hidden

**Same thing under two names or in two places**
- Notification center, Tasks drawer, status "N running", toasts, per-page progress: one task list (0013:403 "One task list") seen from one entry. The mockup already repeats *Running* and *Needs you* in the bell panel and in the drawer. One panel with two groups, *Needs you* and *Working*, satisfies d.16.
- What waits for a person: bell badge, *Review queue* chip, *Documents to review* chip, *Drafts to promote*, saved-search "new", manuscript *Proposals*, Environments *Needs your attention*. Seven inboxes. They can stay where they are and be counted in one.
- Dock *Review*, *Proposals*, *Comments*, and *Proposal*: proposals and comments about the open object. Dock *Reference / Result / Document / Keyword / Theme / Connection / Claim*: "details of what is selected". The 15 tabs reduce to **Agent, Details, Review** plus a tool tab where needed (Variables, Build, Annotations). A record change is needed: identity:167 names Agent, Review, Claim.
- "Grounding": the chip of a code session (0059), the grounded session's scope (0029), "Project knowledge". One word, one control: *Sources it uses*.
- Theme: title bar and Appearance. One can go; identity:170 places it in the title bar.
- TeX and LTeX+ in Tools and in Editor and LaTeX; GROBID in Data sources and Tools; environments in the activity bar and Settings.
- *Import*: add menu (3 rows), Import tab, Imports section, Discover > From sources, Files context menu, Start (2). d.19 requires three entries to open "the same Import tab": keep the entries, make one page.
- Welcome's checklist, Start's composer row and Settings all set up model, TeX and pixi.

**Can sit behind "Advanced" or appear on demand** (no record forbids it): 12-row routing table (d.21 already says the five code kinds are "collapsed by default", 0013:329; **the app opens them** `Models.tsx:35 useState(true)`), thinking ceiling, panels, plugins, package sources and mirror, kernel limits, schemes, quiet hours, disk use, the settings scope switch, domain viewers until a file needs one, sandbox and digest items in the status bar unless something is wrong.

**Must NOT be hidden or removed (quotes)**
- "Nothing is omitted. If the server has no method behind an element yet, draw it anyway in an honest unavailable state" (CLAUDE.md rule 1), and "Nothing is removed from a screen" (0066:45). The simplification needs the owner's word, by changing the mockups.
- "*Needs you* cannot be silenced in the app" (0013:411); "A needs-you row has no dismiss, only *Later*" (identity:117).
- "A confirmation that protects the record cannot be turned off" (identity:112).
- "never names an internal agent" (0013:368), yet the model that did each part stays available "in a detail view on request" (0013:567).
- Unavailability must be visible: agent (0013:293), offline (0013:301), memory (0024 d.6), degraded retrieval (0013:223).
- "Every overridden value is shown as such" (0013:453).
- "a figure never leaves the app without its *n*" (0013:227).
- "The agent is always one click away from any view" (identity:167).
- Discovery detail **should** be hidden: "available on demand but not on screen by default" (0013:203). This is the only written precedent for the simplification and can be generalised.
- Interface size and editor font size are "a requirement, not a polish" (0065:9): keep them easy to find.

## 7. Not verified
Nothing was run: 3.8, 63 and the npm dependency of plugins are from reading. Rows 48, 54-55 (grounded dock) and 60 (all charts) are partial checks. `context-menus.html` rows were counted by a script that includes submenu items. Windows/macOS behaviour, the deb package and real subscription sign-in: not verified.
