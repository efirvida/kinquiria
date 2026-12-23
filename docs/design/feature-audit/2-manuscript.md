# Group 2: files, viewers and the manuscript (ADR 0013 d.5/6/7/11, 0022, 0023, 0034, 0060, 0068, 0071, 0072)

Paths: `R/` = `packages/workbench-app/src/renderer`, `S/` = `packages/workbench-server/src`, `D/` = `docs/decisions`, `M/` = `docs/design/mockups`. "No match" = grep over `packages/*/src` without tests. Code was read, nothing was run. "Draft" = agent mockup the owner has not reviewed.

## 1. Features in force that reach the screen

### Manuscript: writing and building

| Id | What the person can do or see | State and evidence | Place in the records | Mockup | Need |
|---|---|---|---|---|---|
| M1 0060 U2 | Edit the `.tex` in Files, source beside PDF | built `R/viewers/manuscript/ManuscriptViewer.tsx:288-377` | Files, viewer body | files-manuscript.html | daily |
| M2 0060 §4 | Outline of sections under the file tree | built `ManuscriptViewer.tsx:228-234` | side panel, second section | same | daily |
| M3 0013 d.5, 0068 M0-M5 | Build PDF; result, error lines, log, "Not resolved" list | built `BuildPanel.tsx:76-275` | Build button in the head, dock tab Build, status item | files-manuscript-build.html | daily |
| M4 0034, 0068 M7 | See the built PDF beside the text, "Out of date" when older | built `PdfPane.tsx:163-230` | right pane | same | daily |
| M5 0060 U2, 0068 d.9 | Completion of `\cite{`, `\kqfigure{`, `\kqtable{`, `\kqvalue{`, `\kqcite{` | built `R/viewers/manuscript/hooks.ts:70-108` | in the text | files-manuscript.html#complete, files-manuscript-references.html | daily |
| M6 0068 d.9 | Insert a figure, table or value through a picker | built `contextMenu.ts:63-65`, `ReferencePicker.tsx` | context menu > Insert (owner 2026-12-08: no Insert button) | files-manuscript-references.html (draft) | weekly |
| M7 0013 d.5 | Insert a citation or a label reference through a picker | not built, greyed `contextMenu.ts:57-62` | context menu > Insert | menu item only, no picker page | weekly |
| M8 0068 d.4-6 | Notices "definitions added" / "definitions missing, add the line" | built `ManuscriptViewer.tsx:336-341`, `definitions.tsx` | over the source | files-manuscript-references.html | rare |
| M9 0068 d.9 | Value pill and figure thumbnail drawn over the macros | not built: no match for `val-pill`; editor hover is off (`R/ui/TextEditor.tsx:332`) | in the text | manuscript-editor.js:351, files-manuscript-references.html#hover | weekly |
| M10 0013 d.5 | Right click on a value: Show claim, Where it comes from, Refresh | partly, greyed `contextMenu.ts:88-95`; **and it never appears for a real value**: it looks for `\gsval` (`contextMenu.ts:30`), the app writes `\kqvalue` (`packages/formats/src/latex-macros.ts:372`) | context menu | context-menus.html:211 | weekly |
| M11 0013 d.5 | Right click on `\cite`: Open reference, Open PDF, Claims citing it; on `\ref`/`\label`: Go to definition, Find references, Rename | not built: the menu knows only selection, finding, value (`contextMenu.ts:39-152`) | context menu | none in context-menus.html | weekly |
| M12 0013 d.5 | Format: bold, emphasis, monospace, maths | built `contextMenu.ts:104-124` | context menu, Ctrl+B/I | context-menus.html | daily |
| M13 0022 layer 1 | Offline grammar: underline, tooltip, fixes, dictionary, ignore rule | built `GrammarTooltip.tsx`, `useGrammar.ts`, `R/views/settings/Grammar.tsx` | in the text, context menu, status item, Settings > Editor and LaTeX | files-manuscript-grammar.html | daily |
| M14 0071 d.1-8 | Manuscript saves and builds itself after a pause; switch, on by default | not built: no match for `autoBuild` | switch beside Build; status item; Settings > Editor and LaTeX (switch, quiet time) | files-manuscript-autobuild.html (draft) | daily |
| M15 0071 d.9-14 | PDF pages in the theme's colours, figures untouched; one control for the original colours | not built: no match for `pdfPages` | head of the PDF pane and of the reader; Settings > Appearance row | reader-dark-pages.html (draft) | daily |
| M16 0013 d.5 | Jump between source and PDF (SyncTeX) | not built, chip and menu item greyed `PdfPane.tsx:30-40`, `contextMenu.ts:127-131` | chip "Synced to line", context menu Show in PDF Ctrl+Alt+J | files-manuscript.html | daily |
| M17 0068 "waits" | Cite a note, cell, answer, file or link in the PDF | not built, render not decided (D/0068:81-84, :216) | same macros, no picker | none | rare |
| M18 0068:189 | "Flatten for submission": one `.tex` plus figures for the journal | not built, "named here and not designed" | no place decided | none | rare |
| M19 0013 d.6 | Export to DOCX with Pandoc, on request | not built in the app (`research build` only, D/0066 settlement 5) | no place decided | none | rare |
| M20 0060 §11 | "Visual" mode of the manuscript | not built, greyed `Toolbar.tsx:15-23` | mode switch in the head | drawn greyed only | rare |
| M21 0060 §11 | A Markdown file under an association opens as a manuscript | partly: server chooses it (`packages/formats/src/associations.ts:85-120`), no control sets it; Outline and Build of a `.md` not verified | *Open as…* | none | rare |

### Manuscript: review, agent, readiness

| Id | What the person can do or see | State and evidence | Place | Mockup | Need |
|---|---|---|---|---|---|
| R1 0013 d.4/7 | Accept or reject an agent proposal, as a diff card; "stale" when the file moved | partly: the cards work (`Proposals.tsx:39-98`, `DecideDialog.tsx`), but **nothing in the product creates one**: `proposeChange` (`packages/harness/src/proposals.ts:123`) is called only by `S/fixture.ts:473,488`. In real use the tab is always empty | dock tab Proposals (0060:305) or Review (0013, identity.md:167) | files-manuscript.html | daily |
| R2 0013 d.7 | The proposal inside the text with its own Accept/Reject | not built: no ghost widget in `R/viewers/manuscript` | in the text | files-manuscript.html (inserted line), files-manuscript-review.html#ghost (block) | daily |
| R3 0034 | Discuss a proposal; its evidence (claims, runs) | not built, greyed `Proposals.tsx:61-94` | on the card | files-manuscript.html | weekly |
| R4 0034 E2 | Comment on a selection; Reply, Resolve; margin markers | not built, greyed `ManuscriptViewer.tsx:303-310`, `Comments.tsx:11-13` | pane head, context menu Ctrl+Alt+M, "+" on the line, margin, dock | files-manuscript.html, manuscript-comment.html, files-manuscript-review.html (draft) | weekly |
| R5 mockup only | Comment kinds (Comment, Question, Suggestion, To do), @-mentions, @agent, filters by kind and author, Show resolved | not built; **no ADR decides them**, only manuscript-comment.html | composer | manuscript-comment.html:251-282 | rare |
| R6 0013 d.7 | "Anchor lost": the comment is kept and can be re-anchored | not built | card in the dock | files-manuscript.html | rare |
| R7 0034 | Suggesting: a person's edits become tracked changes to accept or reject | not built, greyed `ManuscriptViewer.tsx:325-333` | switch in the pane head | files-manuscript.html | weekly |
| R8 0013 d.5/8 | A private note on a passage of the manuscript | not built, greyed `ManuscriptViewer.tsx:311-318` | pane head, context menu, Ctrl+Alt+N, popover | files-manuscript-review.html#note (draft) | weekly |
| R9 0013 d.5/7 | Claim chips in the text; Link to claim…; Find evidence in library | not built, greyed `contextMenu.ts:125-126` | in the text, context menu, Claim tab | files-manuscript.html (chip); Claim tab only in manuscript.html | weekly |
| R10 0013 d.5 | Ask the agent > Rewrite, Check against sources, Explain, Other | not built, greyed `contextMenu.ts:140-150`; the Agent tab in Files cannot send either (`R/views/files/DockAgent.tsx:72-118`) | context menu, dock Agent | context-menus.html | daily |
| R11 0022 layer 2 | Style proposals for a paragraph; the card says what was checked | not built | ghost proposal; entry = "Rewrite more clearly" (implied, not said) | none | weekly |
| R12 0022 d.2 | A proposal that changes a cite, number or formula is shown as **blocked**, with the reason; blocked ones are counted | not built | proposal card; place of the count not decided | none | rare |
| R13 0022 layer 3 | Write in Spanish, get the English paragraph against the original | not built | no place decided (D/0022:102 "language-pair control" missing) | none | weekly |
| R14 0022 d.6 | See where the text goes; turn layers 2 and 3 off per project | not built | "The Settings view lists them", section not named | none | rare |
| R15 0023 d.1 | Choose a journal's requirements and check against them | not built (`packages/writing/src/schema.ts:69` is a document schema, not shown) | "a readiness panel" (D/0023:96), no place | none | rare |
| R16 0023 d.2 | Checklist PRISMA/CONSORT/STROBE with quoted passages | not built | "a guideline checklist view", no place | none | rare |
| R17 0023 d.3 | Recomputed statistics, sums, N; "not checked" for what cannot be read | not built: no match for `statcheck`, `GRIM` | readiness panel | none | rare |
| R18 0023 d.4 | References that do not resolve, differ from the library, or are retracted, with the date checked | partly: unresolved keys are in the Build panel; the rest not on screen (`checkBib` `packages/writing/src/bib.ts:189` has no UI) | readiness panel | none | weekly |
| R19 0023 d.5 | Blind review of the whole manuscript by several reviewers | not built | no place decided | none | rare |
| R20 0023 d.6 | Claims in the text with weak or missing evidence | not built | readiness panel | none | weekly |
| R21 0023 d.7 | Draft AI-use statement; "reviewed by" only after the person confirms | not built | "a statement draft", no place | none | rare |

### Files and viewers

| Id | What the person can do or see | State and evidence | Place | Mockup | Need |
|---|---|---|---|---|---|
| F1 0060 U1 | Edit any text file in one editor; Save, unsaved dot, conflict card | built `R/viewers/text/TextViewer.tsx`, `R/views/files/FileViewer.tsx:207-268` | Files | files-text.html | daily |
| F2 0060 U9, T3.5 | New file/folder, rename, delete, tree menu | built `R/views/files/treeMenu.ts:44-81`, `FilesShell.tsx:186-291` | side panel head, tree menu | files-new.html, files-tree-actions.html (drafts) | daily |
| F3 context-menus | Open to the side, Reveal, Duplicate, Add to notebook, Ask the agent on a file | not built, greyed with reasons `treeMenu.ts:26-30` | tree menu | context-menus.html | weekly |
| F4 context-menus | Menu of an editor tab: Close others, Close to the right, Split, Reveal in tree, Copy path | not built: `R/views/files/OpenFiles.tsx` has no context menu | tab | context-menus.html:634-644 | weekly |
| F5 0060 §3.3 | *Open as…* and *Always open files like this with…*; a broken rule is reported | partly: server built (`S/viewers.ts:149`, `S/server.ts:1017`); no caller, and `problems` is read nowhere in `R/views/files` | tree and tab menu; "the tree's status" | none | rare |
| F6 0060 §4a U7 | A notebook opens read-only in Files with *Open in Notebooks* | not built: `.ipynb` falls to the text viewer, shown as JSON (`R/viewers/index.ts:119`) | viewer head, tree and tab menus | none | weekly |
| F7 0060 §4a U10 | A mind map opens read-only in Files with *Open in Maps* | not built, same evidence | same | none | weekly |
| F8 0060 §4b A4 | Dialog before moving to another workspace, with *Remember my choice* | not built: no match for `openInWorkspace` | dialog | none | weekly |
| F9 0060 §4b.4 | List of remembered choices, Forget, Forget all | not built | "A Settings section", place for the mockup | none | rare |
| F10 0060 §4b.5 | Coming back to a workspace finds tabs, scroll, dock as left | partly: `R/views/files/useFilesSession.ts` keeps tabs; scroll and dock not verified | all views | none needed | daily |
| F11 0060 U3, 0072 | CSV as a table: edit, sort, filter, find/replace, hide, freeze, undo | built on Jspreadsheet `R/viewers/csv/CsvTable.tsx` | Files | files-csv-sheet.html, files-csv-edit.html | daily |
| F12 0072 d.1-10 | The same table on our own grid: themed menu, edit bar, foot counts, `NA`, sort arrow, all rows of a large file | not built: `jspreadsheet-ce` still in `workbench-app/package.json`; large files give 500 rows (`S/files.ts:25,287`) | Files | same pages | daily |
| F13 0072 d.11-17 | Chart mode: type, then X, Y, Z, colour, size | not built: no match for `echarts` | third mode in the head; selectors in the side panel under the tree | none (`files-csv-chart.html` named, does not exist) | weekly |
| F14 0060 U5 | Markdown: WYSIWYG, Code, Split | not built: no WYSIWYG library; `.md` opens as text | mode switch | none | daily |
| F15 0060 U6 | Images; audio/video player; facts and *Open in system application* for binaries | built `R/viewers/image`, `media`, `binary`; `FileViewer.tsx:229-247` | Files | files-media.html (draft) | weekly |
| F16 0013 d.11, 0060 §11 | A PDF in Files opens in the reader | not built: size, hash and a dead button "Open in reader — not yet available" (`R/viewers/pdf/PdfViewer.tsx:16-19`), although the reader already takes a project path (`R/views/reader/target.ts:18-27`) | viewer | none | daily |
| F17 0060 §4a | *Open in notebook* for a CSV | not built, greyed `R/viewers/index.ts:170` | viewer head | files.html | weekly |
| F18 0060 §7 A1 | The dock agent knows what is selected ("this") in any viewer | not built: `publishSelection` carries only line and column (`R/viewers/types.ts:84`) | dock Agent | none | daily |
| F19 0060 §7 A2 | Agent proposals on any file: diff in text, highlighted CSV cells | not built: no match for `csv-cells`, `proposals.decide` | each viewer | none | weekly |
| F20 0060 §10, 0013 d.11 | 3D meshes, molecules, FITS, HDF5 as plugin viewers | not built, "Proposed, not decided" | viewer; Settings for plugins | none | rare |

### The editor (`odd/tasks/editor-vscode-grade.md`: a task file, not an ADR)

| Id | What | State | Place | Mockup | Need |
|---|---|---|---|---|---|
| E1 phase 1 | Editing basics | partly: folding, find/replace, multi-cursor, line operations, go to line, bracket colours built (`TextEditor.tsx:7-31,294-305`); minimap and guides off; sticky scroll, rulers, whitespace, Alt+Z, trim on save, go to symbol, F1 palette, `.editorconfig`: no match | editor | none | daily |
| E2 phase 1 | Status items act: indentation, encoding, line ending, language | not built: text only (`R/viewers/index.ts:73-83`) | status bar | files-text.html draws them | rare |
| E3 phase 2 | LaTeX: label and environment completion, hover reference/maths, latexindent, word count, templates, bibliography checks, acronyms, errors in the gutter | not built, except cite completion, outline, grammar and the error list in Build | editor, "problems list" | none | daily |
| E4 phase 3 | Search across project files; diff editor; breadcrumbs; peek | not built: no match | not decided | none | weekly |
| E5 phase 4 | Settings > Editor page (about 12 options), shortcut reference, key overrides, Vim/Emacs | not built | new Settings page | none | rare |

**Totals: 67 features. Built 13, partly 7, not built 47.** Not built *and* without any mockup page: 27.

## 2. Overridden

| Earlier | Replaced by | What survives |
|---|---|---|
| 0013 d.5 CodeMirror 6 | 0060 §6 and Q1 (Monaco everywhere) | LaTeX canonical; the context menu's contents; LTeX+; "citations, values, figures and tables are inserted, never typed" |
| 0013 d.6 `\gsval`, `gs-values.tex` | 0068 d.3, d.4, d.11 (`\kq…`, `kq-generated/`) | the idea; `refs.bib`; a coauthor compiles without the app. Seven mockup files and `contextMenu.ts:30` still use the old name |
| 0013 d.7 agent proposal only as ghost widget | nothing replaced it; 0034 d.3 was a temporary allowance | all of d.7 is in force |
| 0013 d.11 list of viewers | 0060 (contract, formats, host) | plugins by manifest; "PDFs open inside the app" |
| Manuscripts entry in the activity bar | 0060 S8 (D/0060:40) | `#/manuscript` redirects to Files. identity.md:164 and the old mockups still draw it |
| 0034 d.3 allowances, d.5 "no Save button" | 0034 amendment 2026-12-10: `files-manuscript.html` is the specification | d.1 (draw it unavailable, invent nothing) and d.4 |
| `manuscript.html` | retired by the same amendment | the page still exists; 11 of its 13 unique elements are carried in the draft `files-manuscript-review.html` |
| 0060 Jspreadsheet CE (D/0060:74-98) | 0072 d.1 | edits stay text operations; sort is a view; undo; view state |
| 0060 column summary and filter row | 0060 amendment 2026-12-09, 0072 d.6 | the per-column *Filter…* dialog stays |
| 0060 U4 chart (X, Y, group, scale, *Save chart*, export) | 0072 d.11-18, "as far as the CSV chart goes" | chart mode with settings under the tree; saving and exporting are out |
| 0068 build only by the Build button | 0071 d.1-4 (automatic, saves first) | the button stays; with the switch off, everything as today |
| 0068 SVG "refused with the mark" (:88, :102, :212) | code: converted to PNG at 300 ppi (`S/kq-svg.ts:23-28`; v1-close.md:107) | the ADR text and `all-records.md` E5 are stale |

## 3. Contradictions

**C1. Two docks for the manuscript. Owner must decide.**
- D/0060:305: manuscript contributes "outline, Build, Proposals, Comments"; `M/files-manuscript.html:308-311` draws Build / Proposals / Comments / Agent. Built: `ManuscriptViewer.tsx:236-260`.
- `docs/design/identity.md:167`: "**Agent**, **Review** and **Claim** tabs. The agent is always one click away from any view". `M/manuscript.html:203-205` and `M/manuscript-comment.html` draw it.
- D/0013:152: "the agent's edits arrive as proposals in the same review flow as a coauthor's"; D/0022:90: "One review flow for coauthors' edits, agent rewrites and language suggestions."
- By the later-record rule the four-tab dock wins (0034 amendment: "the specification of the manuscript is `files-manuscript.html` and its state pages"). But `all-records.md` A7 leaves the choice open, and 0022 was accepted the same day.
- What really differs:

| | Agent / Review / Claim | Build / Proposals / Comments / Agent |
|---|---|---|
| A person's tracked change | in Review | in **Proposals**, beside the agent's |
| Comments | same list, filter All / Changes | own tab |
| Claim | tab | **nowhere**, although 0013 d.5/7 needs claim detail |
| Build log | nowhere | tab, though the head and status bar show the same state |
| Same as other Files types | yes (`FilesShell.tsx:30-34`) | no: the dock's tabs change when the person goes from a `.csv` to a `.tex` (`FilesShell.tsx:304-305`) |

- Suggestion: **Agent and Review everywhere.** Review holds changes and comments in one list with one filter. Claim detail opens from a chip. The build log opens from the status item or from a failure. No feature is lost, and the dock is the same in every file.

**C2. Ghost block or inserted line. Owner must decide.** D/0013:161: "shown as an indigo ghost widget with Accept and Reject", "not in the file until a person accepts it". `files-manuscript.html` numbers the proposed sentence as line 17 of the source. The record favours the ghost; the page that is the specification draws a line. A7 lists it as open.

**C3. Where review is stored.** D/0013:158 "stored next to the source"; `M/manuscript-comment.html:276` "Visible to all coauthors · stored in main.tex.review.json". D/0067:18 "A record the application writes and reads goes inside, whatever its format." 0067 is later and prevails (`.kinquiria/`). The mockup's sentence is then false, and a coauthor who gets only the manuscript folder loses the comments. Confirm with the owner, because E1 designs this file.

**C4. Failed builds: silent or announced?** D/0013:407 "*Failed* shows a toast with the reason", and LaTeX builds are in the list (:397). D/0071:25 "A failed build does not interrupt. It does not open the Build tab or move the focus." 0071 is later but does not mention toasts. With a build after every pause, d.16 as written gives a toast for each half-typed command. Apply 0071 to automatic builds, d.16 only to builds started by hand. Low risk; tell the owner.

**C5. Saving.** Files are saved by hand with Save, a dot and a close question (0060 U1; 0066 settlement 4). D/0071:23: "the manuscript's files are in effect saved a few seconds after each pause". 0071 prevails **for the manuscript only**: two saving habits in one tab bar. *Save* on a manuscript becomes almost always "nothing to save".

**C6. Charts as files.** D/0060:258 *Save chart*, "a file with its own `chart` format and viewer"; D/0013:415 "gives every figure the same export". D/0072:59 "Not in this record: saving a chart as a file, exporting an image". 0072 prevails for CSV. Whether the `chart` format is dropped or waits is not said: owner, not urgent.

**C7. Native menus.** D/0013:128 "a right-click opens a native Electron context menu". D/0072:28 "The menu is `ui/ContextMenu`", which every built menu uses. 0072 prevails for CSV; nothing revokes d.5 elsewhere, and `all-records.md` H2 still lists native menus. Suggest closing it in favour of `ui/ContextMenu`.

**C8. Review marks in the `.tex`.** `editor-vscode-grade.md` phase 2: "track changes and comments (`todonotes`-style) in the gutter". D/0013:158 "the `.tex` stays clean". The ADR prevails over a task file. The same file's "build on save" is overtaken by 0071.

**C9. Status lines that are wrong.** D/0068:5 "none yet" against its own line 4 (M4a-M7 built). D/0060:5 and the README index "R*, U*, A* not started": R1-R3, U1, U2, U3, U6, U8 and U9 (New file) are built. Two units are called U9: *Open as…* in the task file, *New file* in D/0060:277.

**`all-records.md`, corrections.** E5: SVG and the PDF pane are done. E2: the mockup now exists as a draft. H1 says "phases 2 to 4", but phase 1 is only partly built. Missing from the list: a tool that lets the agent create a manuscript proposal (R1; C1 of that file is about the session's card); the PDF in Files (F16); menus on `\cite` and `\ref` (M11); citation and label pickers (M7); value pill and figure preview (M9); the `\gsval` defect (M10); the tab menu (F4); DOCX and flatten (M18, M19).

## 4. Incomplete

- **Proposals have no source.** Card, decision and stale state exist; no agent tool creates one (R1). Layers 2 and 3, @agent and "Rewrite" all depend on it.
- **Files has no working agent.** The dock's Agent tab cannot send in any file (R10), yet identity.md calls it "always one click away".
- **Coauthors.** Names, mentions, "Visible to all coauthors" and "Delete appears only on your own comments" assume several people. The app knows one, the system user (`S/person.ts`). No record says how comments reach someone else.
- **Suggesting and the PDF.** A suggested insertion "is in the file" (D/0013:159). So the automatic build prints unaccepted text, and nothing says so.
- **Readiness (0023)** has seven features and no entry point, place, moment or end. "Needs mockup pages: a readiness panel, a guideline checklist view, a statement draft" (D/0023:96). Also missing: how a journal's requirements are entered.
- **Language pair (0022 layer 3)**: no control, no place to see the kept source text, and a glossary that "must exist" (D/0022:100) and does not.
- **Blocked proposals**: state drawn nowhere; where the count shows is not said. **Cost**: "a budget and a setting are needed" (D/0022:101), not decided.
- **Workspace dialog, remembered choices, *Open as…*, notebook and map previews, Markdown modes, CSV chart**: decided, no page draws them. The Markdown library is still open (D/0060:395).
- **`\cite` and `\ref` menus**: items decided, no card.
- **Two manuscripts in one folder** overwrite each other's `refs.bib` and generated folder (D/0068:192): not decided, no warning on screen.
- **Quiet time** (3 s; the draft says 1 to 30 s) is open for the owner (D/0071:67).
- **Accepting takes two steps**: Accept, then a dialog "Accept this change?" (`DecideDialog.tsx:22`). Nothing decides whether the click itself is the "person's confirmation".

## 5. Pressure on shared surfaces

| Surface | Today, manuscript open | What the records add |
|---|---|---|
| Activity bar | 7 + Settings (`R/ui/ActivityBar.tsx:12-40`) | 0 (Manuscripts was removed) |
| Files side panel | tree + Outline | +1: chart selectors (CSV only) |
| Viewer head | mode switch, Build, Copy path, Save | +1 auto-build switch, +1 *Open in…* action; mode switches for CSV (3) and Markdown (3) |
| Source pane head | Comment, Note, Editing/Suggesting | 0; most of it is dead today |
| PDF pane head | page count, "Synced" chip | +1 page colours |
| Dock tabs | 4 in a `.tex`, 3 in other files | +1 Claim in a `.tex`; readiness, blind review and checklist have no place and would be +1 to +3 |
| Status bar | 11 items in files-manuscript.html; the app adds the connection and running tasks, 13 | +0 items; build gains waiting and saving states; 4 end items become menus (E2) |
| Notifications | none reach the person yet | builds as tasks; proposals waiting; @agent answers |
| Settings | 9 rows | +7: auto-build, quiet time, PDF pages, layer 2, layer 3, language pair, remembered workspaces; +1 page (Editor, about 12 options, keys); journal sets have no place |
| Start screen | - | 0 |
| Context menus | text selection 15 top rows, 12 of its actions greyed; value 3 greyed; CSV has 4 menus with up to about 16 items | +2 menus (`\cite`, `\ref`), +1 tab menu, +1 review card menu, *Open as…*, *Open in…* |
| Dialogs | close unsaved, delete, decide | +1 workspace dialog |

Editor settings are in three places: Appearance (font size, scheme, PDF pages), Editor and LaTeX (engine, grammar, auto-build), and the planned Editor page.

## 6. What can be merged or hidden

**The same thing under several names**
1. Agent proposal, tracked change, style proposal, language pair and "@agent replies as a proposal": all one card, *a suggested change*, with an author. One list, one count.
2. Comment, question, to-do, suggestion (R5): one comment. The kinds have no ADR behind them and can go unless the owner wants them.
3. Note on a selection and comment on a selection: one entry with one choice, "only me" or "everyone". Storage stays separate (note file against review record).
4. *Open in Notebooks*, *Open in Maps*, *Open in reader*, *Open in system application*, *Open in notebook*: one *Open in…* button (0060 §4a already defines one action registry). *Open as…* belongs in its menu.
5. Build button, Build tab, status item, "Out of date" chip, "Synced" chip: one build state. With auto-build on, the button is a fallback.
6. Unresolved references (Build), reference integrity (0023 d.4), bibliography checks (editor phase 2): one list.
7. Readiness, guideline checklist, numbers, claim coverage, blind review, AI-use statement: one entry, **"Check before submitting"**, a page opened from the manuscript's own menu, not dock tabs. Used a few times per paper.

**Hide until needed**
- Visual mode, Suggesting, Comment, Note, "Synced", Evidence, Discuss: seven greyed controls in the daily screen. CLAUDE.md rule 1 requires drawing what the mockup draws, so the mockup must change first.
- UTF-8, LF and language in the status bar; kernel and environment while writing LaTeX.
- Editor phase 4 and minimap, rulers, whitespace: behind F1 or one Advanced block.
- Chart selectors: 0072 d.12 already shows only those the type takes. A good model for the rest.

**Must not be hidden or removed (quotes)**
- D/0022:41 "A proposal that fails is not hidden: it is shown as **blocked**, with the reason".
- D/0022:55 and D/0023:46: no detector, no humanizer; "No readiness score and no pass/fail".
- D/0023:119 "the application never asserts it" (that a person reviewed the text); :120 what cannot be read is "not checked", "never among the ones that pass".
- D/0013:164 "An anchor that still cannot be placed is shown as orphaned, never silently dropped."
- D/0068:93 "Nothing is silent. Every failure is reported by name in the build result and drawn in the PDF".
- D/0071:25 the pane "keeps the last PDF that built and says it is older than the text"; :28 "The Build button is unchanged".
- D/0072:35 "No table shows a part and counts the whole"; :56 rows left out of a chart are counted in words.
- D/0060:209-213 a click in the tree "only selects and previews"; "The agent never changes workspace"; "Every move into another workspace asks first".
- D/0060:339 and 0066 settlement 4: a conflict is shown; "A dirty tab is never dropped silently".
- D/0034:21 "an interface never invents a person, a comment, a claim or a page it does not have".

## Not verified
Nothing was run or photographed. Not checked: ADR-0072's claim that files above 16 MB open blank; scroll and dock kept when leaving a workspace (F10); Outline and Build on a `.md`; whether a mockup draws the decide dialog. Need ratings are my judgement.
