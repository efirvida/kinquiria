# Code quality review, round 1 (2026-12-25)

Repository: `/home/efirvida/Desktop/dev/gentle-science-pi` at the working tree of that day. Read-only: nothing was built, run or edited.
Method: `rg`, `wc`, and three small scripts over `@babel/parser` (function lengths, identical function bodies, exported names with no other user). Numbers exclude `node_modules`, `dist*`, fixtures, `*.po`, `server-sentences.ts`, and tests unless stated.

Totals (non-test source): 1,220 files, about 258k lines including CSS. Tests: 4,584 unit tests in 529 files, 816 Playwright tests in 114 specs (each run in light and dark).

| Package | Source files | Source lines | Test files | Test lines |
|---|---|---|---|---|
| workbench-app | 651 | 116,480 | 121 | 14,929 |
| workbench-server | 198 | 54,356 | 133 | 42,191 |
| harness | 130 | 29,580 | 113 | 22,173 |
| library | 55 | 17,794 | 56 | 16,035 |
| formats | 38 | 8,136 | 34 | 3,651 |
| ledger | 14 | 6,478 | 19 | 5,337 |
| core | 15 | 4,114 | 11 | 2,686 |
| discovery | 19 | 3,953 | 23 | 4,426 |
| writing | 13 | 2,295 | 7 | 1,348 |
| driver | 13 | 2,035 | 5 | 930 |
| compute | 7 | 1,003 | 6 | 681 |
| cli | 3 | 168 | 1 | 293 |
| tests/ui | 48 (helpers) | 8,323 | 118 | 24,823 |

## 1. Dependencies between packages

Declared (`package.json`) and actual (`from "@kinquiria/…"`) agree; no import of an undeclared package was found.

```
core, formats, driver            (no internal dependency)
ledger   -> core
compute  -> ledger
library  -> core, ledger
discovery-> library
writing  -> core, formats, ledger, library
harness  -> core, formats, ledger, library, discovery, compute, writing
cli      -> ledger, writing
workbench-server -> all of the above except cli
workbench-app    -> formats, library (sub-entries), workbench-server (protocol, browser)
tests/ui -> workbench-server
```

- Cycles: none. Lower importing higher: none. Server importing renderer: none.
- Imports by path instead of by entry (3, all in tests):
  - `packages/workbench-app/test/appearance-schemes.test.ts:3` imports `../../workbench-server/dist/methods.js`
  - `packages/workbench-app/test/discover.test.ts:3` imports `../../discovery/src/query.ts` (and `discovery` is not a declared dependency of the app)
  - `packages/workbench-server/src/review-copies.test.ts:18` imports `../../harness/dist/pdf-notes-test-support.js`
- Renderer and the server: 108 imports of `@kinquiria/workbench-server/protocol`, all type-only except one. `packages/workbench-app/src/renderer/bridge/project-cache.ts:1-6` imports the value `validateResult`, which pulls `protocol.ts` -> `methods.ts` (4,224 lines of schemas) into the renderer. `packages/workbench-server/src/protocol.ts:2-4` says "The renderer imports types from here and nothing else". Whether the bundle really carries all schemas was not measured (not built).
- The renderer imports runtime code from `@kinquiria/formats` (55 imports) and from three `library` sub-entries (`/annotations` 21, `/keywords` 5, `/network-groups` 1). These are declared entries in the `exports` maps.
- `harness/extensions/*.js`: 26 files import `../dist/…` by path (see section 4).
- Inside the renderer: `ui/` never imports `views/` (0). `viewers/` imports `views/` 15 times and `views/` imports `viewers/` 18 times, so the two folders depend on each other (e.g. `viewers/shared/PdfGutter.tsx:3-5`, `viewers/manuscript/PdfPane.tsx:5-6`, `viewers/notebook-preview/NotebookPreview.tsx:4-6`, `viewers/chart-data/MeasureNote.tsx:5`).
- Between views (imports `../<other view>/`): analysis->notebook 22, map->notes 20, scripts->notebook 19, discover->library 16, reader->notes 13, library->reader 11, systematic->library 10, notebook->analysis 9, reader->library 9, scripts->analysis 9. Pairs that go both ways: analysis<->notebook, reader<->library, reader<->notes (2 back), notebook<->environments.

## 2. Size

### The 30 largest source files
```
   4224 packages/workbench-server/src/methods.ts
   2611 packages/workbench-server/src/library-service.ts
   2255 packages/ledger/src/engine.ts
   1774 packages/workbench-server/src/server.ts
   1630 packages/library/src/records.ts
   1602 packages/workbench-server/src/agent.ts
   1322 packages/workbench-app/src/renderer/views/reader/ReaderShell.tsx
   1244 packages/workbench-app/src/renderer/ui/TextEditor.tsx
   1193 packages/workbench-app/src/renderer/viewers/manuscript/ManuscriptViewer.tsx
   1167 packages/library/src/admission.ts
   1141 packages/workbench-app/src/renderer/viewers/chart-data/ChartDataViewer.tsx
   1132 packages/harness/src/manifests.ts
   1117 packages/workbench-app/src/renderer/views/notebook/NotebookShell.tsx
   1095 packages/workbench-app/src/renderer/views/library/ReferenceEditor.tsx
   1086 packages/workbench-app/src/renderer/views/library/ReviewQueue.tsx
   1029 packages/workbench-app/src/renderer/views/library/Taxonomy.tsx
   1027 packages/library/src/catalog.ts
    989 packages/workbench-server/src/reviews.ts
    976 packages/workbench-server/src/kernel.ts
    949 packages/harness/src/vocabulary-taxonomy.ts
    948 packages/workbench-app/src/renderer/views/files/FilesShell.tsx
    933 packages/workbench-app/src/renderer/views/discover/DiscoverPage.tsx
    930 packages/harness/src/discover-store.ts
    928 packages/library/src/retrieval-index.ts
    922 packages/workbench-server/src/manuscript.ts
    907 packages/ledger/src/claims.ts
    888 packages/workbench-server/src/documents.ts
    886 packages/core/src/review.ts
    881 packages/workbench-server/src/discover-state.ts
    851 packages/workbench-app/src/renderer/views/library/ImportsInbox.tsx
```

### What lives in the top 12 and where they split

| File | Lines | What is inside | Seams |
|---|---|---|---|
| `workbench-server/src/methods.ts` | 4,224 | The schema registry. 212 top-level statements; `METHODS` alone is lines 1967-4086 (2,120 lines) with 266 methods declared inline, plus 22 `*-methods.ts` files and `methods/` spread in. 420 methods and 41 events in total. Groups by prefix: library 55, manuscript 35, discover 25, agent 19, notebook 19, reviews 18, keywords 16, notes 16, systematic 16, taxonomy 15, ledger 15, vocabulary 14, files 13, environments 13, console 13 … | One `<domain>-methods.ts` per prefix, as already done for 22 domains; the 266 inline ones are the ones never moved (library, manuscript, discover, agent, notebook, notes, files, environments, console, settings). |
| `workbench-server/src/library-service.ts` | 2,611 | `createLibraryService` is one function of 2,092 lines (519-2610) returning an object of 45 methods (return statement 1262-2609, 1,348 lines). Groups: sources list/detail/edit/history (`sources` 147 lines, `source` 124, `sourceEdit` 86), import inbox (`importsPromote` 140, `importsList`, `importsUpdate`, `importsDiscard`, `importsSettle`, `importsKeepApart`, `importsLookupDoi`), reference find/add, libraries registry (`create`, `register`, `rename`, `inspect`, `copy`), retrieval and index, exclusions (`excludeSource`, `restoreExcluded`). | sources / imports inbox / libraries registry / retrieval-index / exclusions, each its own `create…` taking the shared `confined()` and catalog openers. |
| `ledger/src/engine.ts` | 2,255 | One class `FileLedger` of 2,054 lines (202-2255), 67 methods: locking and append, transaction prepare/finish/recover/repair/restore, `reconciledHistory` (265 lines), `reindex` (122), queries (`findings` 106, `stale`, `impact`, `checkCoverage`, `checkOf` 114), export (`exportReadable` 88, `exportEvidence` 58). | write path (lock, append, transactions, recovery) / read model (reconcile, reindex) / queries / export. |
| `workbench-server/src/server.ts` | 1,774 | `createWorkbenchServer` is one function of 1,613 lines (162-1774). It builds about 61 services and a dispatch `table` of 373 entries, nearly all one-line delegations. It also holds 8 copies of the same `ready()`/`start()` agent block (lines 1034-1040, 1059-1063, 1086, 1109, 1134, 1362, 1381, 1397). | composition by domain (`wireLibrary`, `wireKeywords`, …) each returning its services and its slice of the table; one `agentGate(agent)` helper for the 8 copies. |
| `library/src/records.ts` | 1,630 | 118 statements, 90 exports: record types and hand-written validators (`validateImportRecord` 98, `validateAcquisitionRecord` 93, `validateTaxonomyThemes` 70, `validateDescriptorRecord` 64, `validateAuthorshipRecord` 55). | one file per record family (descriptor, acquisition, authorship, import, taxonomy), shared primitives in one. |
| `workbench-server/src/agent.ts` | 1,602 | `configuredAgent` (144 lines), `createAgentService` 963 lines (640-1602) with `onEvent` of 211 lines (1015-1225) and a return object of 313 lines. | agent configuration / event-to-trace translation (`onEvent`, `summaryOf`) / session methods. |
| `renderer/views/reader/ReaderShell.tsx` | 1,322 | One component of 1,196 lines (124-1319): 143 statements, 22 `useState`, 7 `useEffect`, about 20 custom hooks; `overlay` JSX of 135 lines (949), return of 233 lines (1086). | selection-and-note overlay / page actions and keys / the layout. |
| `renderer/ui/TextEditor.tsx` | 1,244 | `TextEditor` of 821 lines (424-1244) with one `useEffect` of 637 lines (532) whose `.then` callback is 595 lines (555): all Monaco wiring. | Monaco set-up split by concern (commands, decorations, completions, sync) as functions taking the editor. |
| `renderer/viewers/manuscript/ManuscriptViewer.tsx` | 1,193 | `Manuscript` of 1,073 lines (121): 127 statements, 14 `useState`, 12 `useRef`, 9 `useMemo`; toolbar, tools, review/comments side, problems side, keys, return 245 lines (948). | toolbar+tools / side panels / key handling. |
| `library/src/admission.ts` | 1,167 | `admitImport` 374 lines (457), `admitReferences` 192 (976), `finalize` 120 (844), `validateRecord` 50. | file admission / reference admission / finalize. |
| `renderer/viewers/chart-data/ChartDataViewer.tsx` | 1,141 | `Chart` of 1,010 lines (132): 27 `useState`, pointer `press`/`drag`, keys (52), `panel` 137 lines (739), a `useContribution` call of 91 lines (886). | pointer interaction hook / side panel / host contribution. |
| `harness/src/manifests.ts` | 1,132 | 10 capability tables (`DISCOVERY_CAPABILITIES` 188 lines, `LIBRARY_CAPABILITIES` 175, `KEYWORD_CAPABILITIES` 154 …). Data, not logic. | one file per capability family, or leave: it is declarative. |

Also over 1,000: `NotebookShell.tsx` (1,117; one component of 1,005 lines with 26 `useCallback`), `ReferenceEditor.tsx` (1,095), `ReviewQueue.tsx` (1,086), `Taxonomy.tsx` (1,029), `library/src/catalog.ts` (1,027).

### Long functions

Functions of 150 lines or more: **219**; of 300 or more: **69**; of 100 or more: 396. The 20 longest:

```
2092	packages/workbench-server/src/library-service.ts:519	createLibraryService	d0
1613	packages/workbench-server/src/server.ts:162	createWorkbenchServer	d0
1196	packages/workbench-app/src/renderer/views/reader/ReaderShell.tsx:124	ReaderShell	d0
1073	packages/workbench-app/src/renderer/viewers/manuscript/ManuscriptViewer.tsx:121	Manuscript	d0
1010	packages/workbench-app/src/renderer/viewers/chart-data/ChartDataViewer.tsx:132	Chart	d0
1005	packages/workbench-app/src/renderer/views/notebook/NotebookShell.tsx:111	NotebookShell	d0
963	packages/workbench-server/src/agent.ts:640	createAgentService	d0
867	packages/workbench-app/src/renderer/views/files/FilesShell.tsx:82	FilesShell	d0
861	packages/workbench-server/src/reviews.ts:129	createReviewsService	d0
821	packages/workbench-app/src/renderer/ui/TextEditor.tsx:424	TextEditor	d0
815	packages/workbench-app/src/renderer/views/discover/DiscoverPage.tsx:119	Page	d0
771	packages/workbench-server/src/discover-state.ts:111	createDiscoverState	d0
756	packages/workbench-server/src/documents.ts:131	createDocumentService	d0
733	packages/workbench-server/src/manuscript.ts:190	createManuscriptService	d0
642	packages/workbench-server/src/kernel.ts:297	createPythonKernel	d0
637	packages/workbench-app/src/renderer/ui/TextEditor.tsx:532	<arg of useEffect>	d1
635	packages/workbench-server/src/ledger-service.ts:127	createLedgerService	d0
634	packages/workbench-app/src/renderer/views/map/MapShell.tsx:64	Shell	d0
632	packages/workbench-server/src/notes.ts:164	createNotesService	d0
600	packages/workbench-server/src/environments.ts:225	createEnvironments	d0
```

Pattern: every server service is one closure `create…Service` (88 such files); 17 of them are over 300 lines. Every renderer page is one function component; 25 `.tsx` files are over 600 lines and 60 over 400 (of 333).

## 3. Duplication

Identical function bodies defined in more than one file: **51 sets, 153 copies** (script over top-level functions; full list in `dup-body.txt` beside this report). The ones that matter:

| Helper | Copies | Where |
|---|---|---|
| "is a plain object" guard (`isRecord`/`object`/`record`, 2 lines) | 18 | `driver/src/confirm.ts:17`, `harness/src/memory.ts:75`, `harness/src/grounded.ts:256`, `harness/src/project.ts:98`, `harness/src/publisher-profiles.ts:36`, `ledger/src/claims.ts:160`, `workbench-server/src/viewers.ts:33`, `json-canvas.ts:43`, `protocol.ts:97`, `ipynb.ts:58`, `methods.ts:524`, `grounded.ts:14`, `agent.ts:454`, `schema.ts:1` … |
| `isPlainObject`/`isObject` (3 lines) | 12 | `core/src/capabilities.ts:128`, `reference.ts:142`, `proposal.ts:115`, `subagent.ts:227`, `locator.ts:76`, `checks.ts:93`, `events.ts:99`, `harness/src/evidence.ts:62`, `ledger/src/identity.ts:131`, `transactions.ts:130`, `library/src/libraries.ts:48`, `records.ts:537` |
| `isNonEmptyString` | 7 | `core/src/reference.ts:146`, `locator.ts:80`, `checks.ts:97`, `events.ts:103`, `ledger/src/identity.ts:135`, `transactions.ts:134`, `library/src/records.ts:541` |
| `isNonNegativeInteger` | 3 | `core/src/reference.ts:156`, `locator.ts:84`, `library/src/records.ts:545` |
| `errno(error)` | 7 | `workbench-server/src/kq-preprocess.ts:116`, `files.ts:64`, `documents.ts:116`, `manuscript.ts:166`, `stream.ts:69`, `map.ts:43`, `notebook.ts:272` |
| path confinement `confine(path)` (same first 3 lines: NUL check, `realpathSync`, `workspacePath`) | 7 | `workbench-server/src/files.ts:172`, `documents.ts:135`, `manuscript.ts:201`, `map.ts:142`, `notes.ts:193`, `notebook.ts:300`, `hdf5.ts:158`; other confinement helpers: `harness/src/pdf.ts:89` `inside`, `harness/src/application-folder-guard.ts:63`, `harness/src/libraries-tool.ts:28`, `workbench-server/src/citations-scan.ts:111`, `workbench-app/src/main/main.ts:303` |
| streamed file sha256 (10 identical lines) | 3 | `workbench-server/src/files.ts:343`, `documents.ts:341`, `reader.ts:55` |
| sha256 one-liners | 16 named helpers; `createHash("sha256")` at 47 places in 42 files | `ledger/src/engine.ts:104` `sha256Hex` and `library/src/assets.ts:22` `sha256Bytes` are the exported ones; local copies at `compute/src/local.ts:43`, `compute/src/environment.ts:40`, `harness/src/workspace.ts:59`, `retrieval-service.ts:181`, `vocabulary-index.ts:96`, `workbench-server/src/kq-artifacts.ts:10`, `kq-preprocess.ts:115`, `notebook-notes.ts:169`, `history.ts:66`, `grounded.ts:17`, `environments.ts:223`, `library-service.ts:2299` … |
| atomic write (`writeAtomic`) | 4 named; 25 files do temp-file-then-`rename` by hand | `harness/src/project.ts:153`, `project-migration.ts:420`, `proposals.ts:92`, `workbench-server/src/annotations.ts:303`; by hand in `settings-store.ts`, `agent-store.ts`, `submission-store.ts`, `notes.ts`, `map.ts`, `manuscript.ts`, `citations.ts`, `citation-keys.ts`, `bibliography.ts`, `history.ts`, `review-copies.ts`, `harness/src/review-store.ts`, `discover-store.ts`, `project-keywords.ts`, `library/src/libraries.ts`, `assets.ts` … |
| read JSON or nothing | 5 named; `JSON.parse(readFile…)` at 52 places in 47 files | `harness/src/discover-store.ts:304`, `writing/src/writing.ts:79` (same body as `ledger/src/handoff.ts:183`), `workbench-server/src/history.ts:156`, `library-exclude.ts:153`, `kq-artifacts.ts:13` |
| error to text (`error instanceof Error ? error.message : String(error)`) | 31 inline in 26 files; 2 named | `library/src/retrieval-index.ts:196` `errorText`, `harness/src/embedding-provider.ts:89` `errorText` |
| median | 5 | `formats/src/chart-find.ts:169` = `formats/src/pdf-table.ts:32` (same body), `formats/src/chart-trace.ts:114`, `harness/src/pdfjs-text.ts:63`, `harness/src/lowfi-provider.ts:341`, `writing/src/voice.ts:46` (`middle`) |
| 3x3 matrix `multiply` (12 lines) and reading `order` (14 lines) | 3 and 2 | `harness/src/lowfi-provider.ts:116`, `pdfjs-page-text.ts:44`, `pdfjs-text.ts:67`; `pdfjs-page-text.ts:111`, `pdfjs-text.ts:141` |
| slug | 6 | `harness/src/project.ts:167`, `workbench-server/src/library-service.ts:470`, `notebook-notes.ts:33`, `vocabulary-taxonomy.ts:41`, `writing/src/schema.ts:54`, `library/src/annotations.ts:389` (bodies differ; not checked whether they must) |
| clamp | 4 | `renderer/ui/panels.ts:26`, `views/reader/useZoom.ts:5`, `views/library/BibliometricsNetwork.tsx:59` (`within`), `discovery/src/providers-more.ts:15` vs `providers.ts:5` |
| JSON validators `fields`/`isRecord`/`oneOf`/`string`/`nonEmpty` | 2 each (5 helpers) | `workbench-server/src/json-canvas.ts:43-67` and `ipynb.ts:58-82` |
| `events`, `fieldText`, `squash` | 2 each | `harness/src/theme-proposals.ts:93,129,131` and `keyword-inference.ts:80,115,117` |
| `openLedger`, `libraryRoot` | 2 each | `harness/src/write-tools.ts:49` = `record-tools.ts:20`; `taxonomy-tools.ts:27` = `curation-tools.ts:48` |
| `result(details)` and `dialog` in extensions | 9 and 3 (+2 of another `result`) | `harness/extensions/memory.js:4`, `project.js:6`, `write.js:8`, `grounding.js:13`, `curation.js:18`, `taxonomy.js:8`, `proposals.js:8`, `record.js:6`, `workspace.js:14`; `write.js:9`, `taxonomy.js:9`, `proposals.js:9` |

Renderer:

| Piece | Copies | Where |
|---|---|---|
| `messageOf` / `refusalOf` | 2 definitions each | `renderer/bridge/bridge.tsx:25,34` and `renderer/bridge/refusal.ts:16,31`. Only `refusal.ts` writes the server's sentence in the person's language (ADR-0076) and knows `model_not_chosen`. **100 files import `messageOf` from `bridge/bridge`, 12 from `bridge/refusal`.** Whether those 100 places show English to a Spanish reader was not verified by running the app. |
| `useOnline` | 2, identical body | `renderer/ui/useOnline.ts:3`, `renderer/views/environments/useOnline.ts:3` |
| "when" formatting | 5 modules | `ui/relativeTime.ts`, `views/files/when.ts`, `views/notebook/when.ts`, `views/agent/when.ts`, `views/notes/when.ts`; `ui/relativeTime.ts:4-9` and `views/agent/when.ts:15-18` repeat the same "now / N min" steps; 65 `toLocale*`/`Intl.DateTimeFormat` calls in all |
| `joined` (text of an nbformat value, 6 lines) | 4 | `workbench-server/src/notebook-notes.ts:25`, `views/notebook/Outputs.tsx:21`, `Figure.tsx:7`, `cellchrome.ts:104` (+ `copyout.ts:7` = `views/scripts/Console.tsx:15`) |
| `textOf`, `baseName`, `fold`/`normalizeTerm`, `surname` | 2 each | `views/notebook/cells.ts:3` = `runAll.ts:4`; `ui/paths.ts:1` = `views/notebook/types.ts:39`; `views/library/keyword-group-list.ts:257` = `keyword-suggest.ts:23`; `workbench-server/src/citation-keys.ts:98` = `viewers/manuscript/citations.ts:17` |
| Trees (`role="tree"`) | 5 separate implementations | `views/files/FileTree.tsx` (198), `views/notes/NotesSide.tsx` (181), `views/ledger/LedgerSidePanel.tsx` (216), `views/reader/ReaderContents.tsx` (287), `views/library/LibrarySwitcher.tsx` (430). No shared tree in `ui/`. Not compared line by line. |
| Sortable tables (`aria-sort`) | 4 | `views/library/LibraryTable.tsx`, `views/notes/NotesTable.tsx`, `views/environments/EnvironmentPage.tsx`, `viewers/csv/Grid.tsx`; `<table>` in 35 files |
| Dialogs | one shared `ui/Modal.tsx`, used by 23 files; 7 files draw `role="dialog"` themselves | `shell/ForYou.tsx`, `shell/Palette.tsx`, `ui/PanelButton.tsx`, `views/reader/NoteCard.tsx`, `viewers/csv/FilterBox.tsx`, `views/library/FilterPanel.tsx`, `views/agent/AboutSession.tsx`; `views/startup/StartupDialog.tsx` uses a raw `<dialog>` |
| Menus | consistent: `ui/Menu.tsx` imported by 84 files; `role="menu"` outside `ui/` only in `views/library/VocabularyMap.tsx` | |
| Naming field | one: `views/files/NameField.tsx` | not checked whether the 15 files that rename use it |

## 4. Seams inside workbench-server and harness/extensions

- `methods.ts` is the schema registry: 420 methods, 41 events. 154 methods live in 22 `*-methods.ts` files and `methods/`; **266 are still declared inline** in the 2,120-line `METHODS` literal (`methods.ts:1967`).
- `server.ts` is the composition root and the dispatch table: 373 entries in `table` (`server.ts:1160`), almost all `"x.y": (params) => service.method(params)`. Logic found in it: the 8 repeated agent gates (above), `settings.set` calling `grammar.configurationChanged()` (`server.ts:1206-1210`), a hard-coded `settings.tools` answer `not_available` (`server.ts:1213-1216`).
- Services: 88 `create…Service/State/Store` modules. The package is 54,356 lines, more than `library` + `ledger` + `discovery` + `writing` + `formats` + `core` together (42,770). The header of `library-service.ts:1-5` says "the only logic of its own is presentation", but 79 of 188 server source files import `node:fs` directly, and these modules have no dependency on the protocol or on refusals, so they are domain or infrastructure code living in the server: `kernel.ts` (976), `ltex-checker.ts` (603), `manuscript-build.ts` (587), `kq-preprocess.ts` (487), `managed-tool-archive.ts` (419), `citation-keys.ts` (285), `synctex.ts` (284), `citations-scan.ts` (254), `ipynb.ts` (231), `json-canvas.ts` (189), `submission-references.ts` (190), `kq-figures.ts`, `kq-values.ts`, `kq-tables.ts`, `latex-printable.ts`, `bibliography.ts`. The manuscript ones (`kq-*`, `manuscript-build`, `synctex`, `citation-keys`, `bibliography`, `latex-printable`: about 2,700 lines) belong with `writing` (2,295 lines today); `ipynb.ts`/`json-canvas.ts` with `formats`.
- 15 file names exist in both `harness/src` or `library/src` and `workbench-server/src` (`grounded.ts`, `discover-expand.ts`, `keyword-inference.ts`, `keyword-variants.ts`, `theme-proposals.ts`, `vocabulary.ts`, `vocabulary-taxonomy.ts`, `vocabulary-proposals.ts`, `vocabulary-migration.ts`, `memory.ts`, `annotations.ts`, `bibliometrics.ts`, `folder-import.ts`, `fulltext.ts`, `retractions.ts`…): the server file is the service over the package file. Not a defect, but the names do not say which is which.
- `harness/extensions/`: **26 plain `.js` files, 2,036 lines**, each importing `../dist/index.js` (or `../dist/delegation/…`) by path. Typing: none (0 `@ts-check`, 0 JSDoc type tags; the JSON schemas of the tools are hand-written object literals). Tests: 29 `.test.mjs` files, 2,815 lines; 25 of 26 extensions have a test of the same name (`judge-model.js` has none of its own; it is used by `discover.js:8` and `systematic.js:2`). Largest: `library.js` 253, `discovery.js` 240. `package.json:41` lists 24 extensions for Pi; `grounding.js` and `judge-model.js` are not in that list (`grounding.js` is loaded by path by `code_delegate`, per `grounding.test.mjs:62`).

## 5. Dead and stale

- Exported and never named anywhere else in the repository (name appears once): **36** (16 values, 20 types). Values:
  - `packages/core/src/events.ts:226` `isValidEvent`
  - `packages/harness/src/vocabulary-index.ts:62` `CITATION_GAPS`
  - `packages/harness/src/index.ts:32` `HARNESS_STATUS`
  - `packages/workbench-app/src/renderer/theme.ts:34` `rememberTheme`
  - `packages/workbench-app/src/renderer/ui/StatusLabel.tsx:24` `NotYetAvailable`
  - `packages/workbench-app/src/renderer/ui/Unavailable.tsx:13` `unavailableBecause`
  - `packages/workbench-app/src/renderer/views/notebook/cellops.ts:189` `insertAtEnd`
  - `packages/workbench-app/src/renderer/views/agent/Conversation.tsx:223` `TraceItem`
  - `packages/workbench-app/src/renderer/views/library/types.ts:24` `ALL_LIBRARIES`
  - `packages/workbench-app/src/renderer/views/library/taxonomy-editor.ts:11` `RESERVED_ROUTES`
  - `packages/workbench-app/src/renderer/views/library/library-remove.ts:17` `noPdfReason`
  - `packages/workbench-app/src/renderer/views/library/VocabularyMigration.tsx:82` `migrationUnknown`
  - `packages/workbench-app/src/renderer/views/library/vocabulary-map.ts:452` `HUB_VALUE`
  - `packages/workbench-app/src/renderer/viewers/manuscript/grammar.ts:43` `findingAt`
  - `packages/workbench-app/src/renderer/views/reader/anchor.ts:186` `locatorText`
  - `packages/workbench-app/src/renderer/views/notes/note-graph.ts:10` `TIE_KINDS`
  Name-based: a name that also exists elsewhere by coincidence is missed, so the true number is higher.
- Exported but used only inside their own file: **686** (workbench-server 180, workbench-app 165, harness 129, library 126, core 60). Used only by tests: **224**. Some are deliberate public API of a package (`core`, `library` index re-exports were not separated out); lists in `onlylocal.txt`, `onlytests.txt`.
- Files nothing imports: `packages/harness/src/delegation/scout.ts` (27 lines; no importer and not named in `package.json`). The rest are entries (`http-entry.ts`, configs, scripts).
- Markers: `TODO` 0 in our code (3 hits are fixtures), `FIXME` 0, `HACK` 0. `@deprecated` 5 in 4 files.
- Old product name: `gentle-science` 0 hits in any case. **`GS_` environment names: 41 uses of 15 names in 13 source files**, against 19 `KINQUIRIA_` names: `GS_UI_STATE`, `GS_MAX_THINKING`, `GS_TRACE_FULLTEXTS`, `GS_CODE_MODEL`, `GS_LIVE_TRACES`, `GS_GENTLE_PI`, `GS_CODE_THINKING`, `GS_CHILD_TOKEN_CAP`, `GS_GROUNDING_{WORKSPACE,PROPOSALS,NOTES,LIBRARY,LEDGER}`, `GS_ENGRAM_URL`. Worst: `harness/src/delegation/code.ts` (10), `harness/extensions/grounding.js` (6), `harness/src/delegation/service.ts` (4), `extensions/project.js` (3), `harness/src/site-gate.ts`, `harness/src/memory.ts`, `extensions/workspace.js`, `discovery/src/acquire.ts` (2 each).
- Environment names in documents that no code reads: `GS_ALLOW_SHORT_TOKEN`, `GS_AUTH_JSON`, `GS_MODEL`, `GS_CHILD_CONFIG`, `GS_SESSION_KIND` (all under `odd/tasks/` or `experiments/`, i.e. old task files).
- `gentle-pi` in source: 12 hits in 7 files. Legitimate (the code agent is that program): `harness/src/delegation/code.ts:101,160`, `grounding.ts:4`, `extensions/delegation.js:79`. The server guards the name from the UI at `workbench-server/src/agent.ts:446` and `providers.ts:398`. A fixture still carries it: `workbench-server/src/fixtures/agent-demo.json:36` (`"target": "gentle-pi/scout"`).
- "legacy": 61 hits in 28 files; `harness/src/project-migration.ts` (806 lines, 19 hits), `vocabulary-migration.ts` (667), `legacy-project.ts` (100), `renderer/viewers/shared/legacyRead.ts`. About 1,570 lines of migration from earlier layouts; whether any project still needs them is the owner's call.
- Plan vocabulary left in comments (`M1`, `M4c`, `Phase M`, `U2`, `slice N`): 69 comments in 50 files, e.g. `ledger/src/transactions.ts:2` ("the M1 substrate"), `ledger/src/handoff.ts:2`, `workbench-server/src/kq-preprocess.ts` (5), `methods.ts` (7). ADR references in comments: 1,057 in 539 files (these are useful, kept).
- "not available" answers still hard-coded: `workbench-server/src/server.ts:1213-1216` (`settings.tools`: "Tool inventory and disk use are not yet available"); `renderer/ui/Unavailable.tsx:10,21` and `ui/ShowMore.tsx:39` write "not yet available" in English inside a template string (not through the translation macro; not verified whether a caller translates).
- Settings: all 13 named keys of `SETTING_KEYS` (`methods.ts:1753`) have a reader. `files.openWithoutAsking` and `packages.mirror` are in `PERSONAL_KEYS` and read (`settings.ts:37`, `views/settings/Notebooks.tsx:68`). None found unread.
- Documents (context for the owner's second request, not audited in depth): `ARCHITECTURE.md` is 2,148 lines with 66 hits of plan vocabulary (`gentle-pi`, `GS_`, `M<n>`, slice, milestone); `packages/harness/README.md` 11, `packages/library/README.md` 7.

## 6. Types and errors (non-test source)

| Measure | Count | Files | Worst |
|---|---|---|---|
| `any` (`: any`, `as any`, `any[]`) | 12 | 12 | one each |
| `as unknown as` | 57 | 45 | `views/reader/ReaderShell.tsx` 4 |
| `as never` | 44 | 24 | `workbench-server/src/settings.ts` 4, `references.ts` 3, `library/src/curation.ts` 3, `ledger/src/transactions.ts` 3 |
| non-null `!` | 7 | 5 | `views/library/selection.ts` 3 |
| `@ts-expect-error` | 71 | 46 | **all 71 are the same line**: `TS5097: native Node source tests require .ts` on an import with a `.ts` extension (`views/notebook/document.ts` 7, `views/library/vocabulary-map.ts` 4) |
| `biome-ignore` | 395 | 188 | 223 accessibility rules (`lint/a11y/*`), 100 `useExhaustiveDependencies`, 52 `noArrayIndexKey`; `views/notebook/Outputs.tsx` 10, `CellView.tsx` 10 |
| empty `catch {}` | 1 | 1 | `workbench-app/scripts/i18n.mjs:64` |
| `catch` whose body is only a comment | 166 | – | `workbench-server/src/agent.ts` 3, `ledger/src/engine.ts` 3, `views/reader/openPdfs.ts` 3 (each says why; not read one by one) |
| `.catch(() => {})` / `=> undefined` | 140 | 83 | `workbench-server/src/history.ts` 9, `manuscript.ts` 5, `managed-tool.ts` 5 |
| `void promise` statements | 210 | 113 | `server.ts` 7, `ManuscriptViewer.tsx` 7 |
| `new MethodError(` | 67 | 27 | against 499 `refusal(` in 80 files. `server.ts` 8 (the agent gate), `systematic.ts` 8, `reviews.ts` 8, `library-service.ts` 7, `environments.ts` 6. Three are the definition itself (`errors.ts:63,68,88-90`). The rest pass a text built at run time (`charts.ts:138,141`, `own-values.ts:93`, `project-descriptor.ts:102,114`, `viewers.ts:171`, `retractions.ts:213`, `notes.ts:773`, `documents.ts:261,730,733`), so these refusals are not sentences that get translated. |
| `throw new Error(` | 657 | 170 | packages below the server: `harness/src/systematic-store.ts` 27, `proposals.ts` 22, `pdf.ts` 21 |
| `console.*` | 13 | 5 | scripts and `main.ts`; fine |

## 7. Tests

- Source with no test that names it (same stem, or imported by a test of its package or of `tests/ui`):

| Package | Source files | Without | Lines without | Share of lines |
|---|---|---|---|---|
| workbench-app | 625 | 414 | 80,062 | 69% |
| writing | 13 | 4 | 791 | 34% |
| discovery | 19 | 5 | 1,077 | 27% |
| driver | 12 | 4 | 335 | 18% |
| workbench-server | 189 | 53 | 8,359 | 16% |
| formats | 37 | 4 | 341 | 4% |
| library | 55 | 8 | 724 | 4% |
| harness | 129 | 11 | 980 | 3% |
| ledger, core, compute, cli | – | 2 / 0 / 0 / 0 | 76 | ≤1% |

  The app's 69% is React components, which the 816 Playwright tests exercise through the page; that coverage was not measured. Largest server modules with no test of their own name or import: `ledger-service.ts` (762), `bibliometrics-schemas.ts` (486), `review-freeze.ts` (482), `vocabulary-taxonomy.ts` (444). Others: `discovery/src/acquire-sources.ts` (492), `providers-more.ts` (435). Largest pure logic in the renderer without a unit test: `views/files/check/words.ts` (656), `shell/useForYou.ts` (498).
- Tests that only assert a mock: mocks are almost absent (9 `mock.fn/method` in 6 files; 3 assertions on call counts). Not a problem here.
- Skipped: 51 `skip` sites, **all conditional** on the machine (Poppler, xelatex, sqlite-vec, bwrap, ipykernel) or "one launch is enough" for the dark project. No unconditional `skip`, `todo`, `only` or `fixme`.
- Slow (not run; proxies): Playwright `timeout: 120_000`, `workers: 2`, two projects, so 816 × 2 runs. 152 `test.slow`/`setTimeout`/long `timeout:` in 53 files (`manuscript-build.spec.ts` 17, `manuscript-grammar.spec.ts` 15, `folder-import.spec.ts` 9). 20 `waitForTimeout` in 12 specs (`manuscript-build.spec.ts` 8). 106 sleeps in 48 unit-test files (`workbench-server/src/discover.test.ts` 7, `contract.test.ts` 7, `kernel.test.ts` 6).
- Largest test files: `workbench-server/src/discover.test.ts` 2,164, `contract.test.ts` 2,157, `notebook.test.ts` 1,314, `kernel.test.ts` 1,168, `settings.test.ts` 1,095.

## 8. Renderer structure

- Folders: `shell/` (8 files, 1,395 lines), `ui/` (58 files, 7,012), `viewers/` (107 files, 18,561), `views/` (423 files, 83,298), `bridge/` (5, 525), `i18n/`, `appearance/`, `languages/`. The pattern holds one way (`ui` never imports `views`); `views` and `viewers` import each other (section 1).
- Views by size: library 89 files / 25,012 lines (30% of `views/`), reader 7,123, notebook 6,853, agent 6,776, files 6,673, settings 6,180, discover 4,794, notes 4,380, map 3,291, ledger 3,257.
- State: no state library. Server data through `useRequest` (214 uses in 111 files) **and** through direct `bridge.request(` (349 uses in 122 files); events through `useEvent` (189). 6 React contexts, 18 files with `useSyncExternalStore`, `localStorage` in 11 files. Page state is `useState` inside the page: `ChartDataViewer` 27, `ReaderShell` 22, `FilesShell` 19, `NotebookShell` 17, `ManuscriptViewer` 14, `DiscoverPage` 14.
- CSS: `app.css` is 50 lines of 44 `@import`s; the look comes from the mockups' own stylesheets in `docs/design/mockups/*.css`, imported by relative path. App-owned CSS is 14 files in `styles/` (806 lines; `workbench.css` 201) plus `views/reader/reader.css` (83) and `startup.css` (45). Inline `style={{` 118 times in 67 files. So the app's styling depends on files under `docs/`.
- Components: 333 `.tsx`; 60 over 400 lines, 25 over 600, 10 over 1,000 lines of file. 14 file names repeat in different folders (`when.ts` ×4, `useOnline.ts`, `useSheet.ts`, `clipboard.ts`, `citations.ts`, `format.ts`, `menus.ts`, `unsaved.ts`, `words.ts`, `types.ts` …).

## Not verified

- Nothing was built or run: bundle contents, test durations and Playwright coverage of components are not measured.
- The dead-export and no-test lists are name-based.
- The effect of the two `messageOf` on what a Spanish reader sees was read in code, not seen in the app.
- Trees, tables and slug helpers were counted, not compared line by line.
