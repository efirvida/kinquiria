# Group 5: vocabulary, notes, maps, references as anchors, PDF reader

Sources: ADR 0011, 0029, 0030, 0033, 0038, 0039, 0040, 0041, 0054, 0056, 0063, and 0013 d.8 and d.15; cited parts of 0006, 0013 d.9/d.25, 0014, 0024, 0058, 0062, 0066, 0067, 0068, 0071, 0072. "Built" was read in the code, not run. Paths: `R/` = `packages/workbench-app/src/renderer/`, `S/` = `packages/workbench-server/src/`, `H/` = `packages/harness/src/`, `L/` = `packages/library/src/`, `D/` = `docs/decisions/`, `M/` = `docs/design/mockups/`. The frequency column is this reviewer's judgement.

## 1. Features in force that reach the screen

### Vocabulary (Library activity, side panel section "Vocabulary")

| # | Decision | What the person can do or see | State and evidence | Place | Mockup | Need |
|---|---|---|---|---|---|---|
| 1 | 0011 d.1-2; 0013 d.9 | Keywords table: variants grouped by normal form, filter, sort, "Show variants" | built, `R/views/library/Keywords.tsx:395-560` | view `#/library/keywords` | `keywords.html` | weekly |
| 2 | 0011 d.4, 0038 d.1 | Provenance of a keyword (extracted, inferred, written by you), documents per origin; New keyword | built, `Keywords.tsx:76-78`, `KeywordDock.tsx:405-425` | table column, dock Keyword tab | `keywords.html` | weekly |
| 3 | 0011 d.2, 0038 d.1 | Preferred term: group variants, edit, split | built, `TermEditor.tsx`, `KeywordDock.tsx:434-450` | "New" menu, dock, dialog | `keyword-group.html`, `term-editor.js` | weekly while organising |
| 4 | 0011 d.4 | Ask the agent for variants of a keyword | built, `KeywordDock.tsx:510-535` | dock foot, Keyword tab (also on the map) | `keywords.html` | rare |
| 5 | 0011 d.2-4 | Review queue: accept, reject, split pairs; inferred keywords; unstable / cannot tell; proposed themes | built, `ReviewQueue.tsx:610-725` | view `#/library/review-queue`, with count chip | `keyword-review.html` | weekly |
| 6 | 0011 d.4 | Start keyword inference for a source | partly: server `keywords.infer.ask` (`S/keyword-inference-methods.ts:19`); the renderer only lists and decides (`ReviewQueue.tsx:105,187`), no match for `keywords.infer.ask` in `packages/workbench-app/src` | no place decided | none | rare |
| 7 | 0011 d.1(b)-2 | Import a controlled vocabulary (MSC2020, OpenAlex topics) as pending proposals | not built, drawn unavailable, `ReviewQueue.tsx:682-685` | group in the Review queue; where it starts is undecided | `keyword-review.html` | rare |
| 8 | 0011 d.2, 0013 d.9 | Decision probes (a pair judged in both orders) | partly: drawn from data, `ReviewQueue.tsx:840-905`; no real decision model bound (0011 d.4) | dock Proposal tab | `keyword-review.html` | audit |
| 9 | 0011 amend. 1 | Measured precision of the model's variants, with sample size, before they count | not built (G3); 0011 says to build | no place decided | none | audit |
| 10 | 0013 d.9, 0040 | Taxonomy: tree of themes, definition, Includes/Excludes, reserved routes, add, edit, move, delete | built, `Taxonomy.tsx:315-1060`, `ThemeEditorModal.tsx` | view `#/library/taxonomy` + dock Theme | `taxonomy.html` | weekly while organising |
| 11 | 0040 d.2-3 | History of the taxonomy and of a theme (change log) | built, `TaxonomyHistory.tsx` | History button; list in dock Theme | `taxonomy.html` | audit |
| 12 | 0040 d.4 | Confirm a source in a theme, move it, add an article by hand; "Confirmed only" count | built, `Taxonomy.tsx:355-370,961-1056` | dock Theme, toolbar | `taxonomy.html` | weekly |
| 13 | 0013 d.9 | Agent proposes themes | built, `Taxonomy.tsx:337-357`, `ThemeProposals.tsx` | Taxonomy toolbar, Review queue | `taxonomy.html` | rare |
| 14 | 0013 d.9, d.25; 0054 | Vocabulary map: co-occurrence graph, theme links, threshold, legend, zoom, expand, SVG export | built, `VocabularyMap.tsx`, `GraphCanvas.tsx` | view `#/library/vocabulary-map` | `vocabulary-map.html` | rare |
| 15 | 0013 d.9 | "Inferred keywords" switch on that map | drawn off, reason "No keyword is inferred by an agent yet" (`VocabularyMap.tsx:58`); the reason is stale (row 5-6) | map toolbar | same | rare |
| 16 | 0013 d.9, 0040 d.6 | Save the vocabulary map as a canvas the person can edit | not built, `VocabularyMap.tsx:59,851` | bar under the map | same | rare |
| 17 | 0013 d.9 | "Appears in": notes, claims, manuscript passages of a keyword | partly: Keyword dock and Taxonomy show "Cited in" (`ProjectToggle.tsx:191-200`); on the map it is off with a stale reason "The server keeps no index" (`VocabularyMap.tsx:60,1035`), though the index exists (`H/vocabulary-index.ts:61`) | dock Keyword on three views | same | rare |
| 18 | 0038 d.2-3; 0054 d.3 | One library at a time or "All in the path"; a read-only library's vocabulary is locked, with the reason | built, `KeywordScope.tsx`, `Keywords.tsx:458,476` | scope buttons, Libraries tree | `keyword-scope.js` | weekly |
| 19 | 0038 d.4; 0039 d.7 | Select keywords, terms and themes "for this project" | built, `ProjectToggle.tsx:30-50` | Project column, docks, reference keywords | `project-cell.js` | weekly |
| 20 | 0038 d.5; 0039 d.3, d.8 | What the project cites is in the project; says where; cannot be removed while cited | partly: notes, canvases and manuscripts are scanned for `[[kw:]] [[term:]] [[theme:]] [[taxonomy:]]` (`H/vocabulary-refs.ts:201-210`); Discover queries, saved searches and saved keyword maps are gaps (`H/vocabulary-index.ts:62-69`) | Project fact and "Cited in" | `keywords.html` | rare |
| 21 | same | Insert such a citation without typing the syntax; broken ones listed | not built: no match for `[[kw` in `R/`; `findBrokenCitations` not in any method (`odd/tasks/library-source-types-keyword-groups.md:25`) | no place decided | none | rare |
| 22 | 0038 d.4 | Filter the Library by the selection (keyword, term, theme) | not built: `LibraryTable.tsx:95-130` has a text filter and three unavailable filters | no place decided | none | weekly |
| 23 | 0013 d.9, 0038 d.4 | Build a Discover search from the vocabulary, expansion declared | partly: built from terms and themes (`R/views/discover/BuildMode.tsx`, `useBuild.ts:55`); not from the project's selection (no match for `keywords.selection` there) | Discover, "build" mode | `discover.html` | weekly |
| 24 | 0038 d.6; 0041 | Move an old project's vocabulary into its libraries (plan, run, clean up) | built, `VocabularyMigration.tsx` | banner on Keywords | `vocabulary-migration.html` | once |
| 25 | 0030 d.8 | A keyword, term or theme lists the notes tagged with it | not built: "Cited in" counts wikilinks, not tags | vocabulary docks | none | rare |
| 26 | 0011 d.5, amend. 2 | Approve or refuse "these two authors are one person" | not built in the UI: `proposeAuthorMerges` is used only by an agent tool (`H/library-tools.ts:204`) | no place decided | none | rare |
| 27 | 0011 d.6-9 | ORCID and affiliation of each author; look them up | partly: shown (`ReferenceDetail.tsx:89-113`, `R/views/discover/ResultPanel.tsx:134`); lookups are agent tools only (`H/orcid-tool.ts`) | reference details | `library.html` | rare |
| 28 | 0011 d.10 | Tree of references and citations of a source | partly: agent tool only (`L/reference-tree.ts`, used by `H/library-tools.ts`); Discover has a citations mode (`CitationsMode.tsx`) | 0013 d.9 "views over the library" | `discover-citations.html` | rare |
| 29 | 0011 d.11; 0013 d.15 | Bibliometrics with denominators and five networks | built as tables, hand-drawn charts and a JSON export (`Bibliometrics.tsx:196`, `BibliometricsNetwork.tsx:9-20,243`) | Library view "Bibliometrics" | `library-bibliometrics.html` | rare |
| 30 | 0013 d.9, d.15 | Those networks drawn by the one graph view, clustered; exports SVG, PNG, PDF, CSV, VOSviewer | not built: no match for `cytoscape`, `networkanalysis`, `echarts` in any `package.json`; VOSviewer writer unused by app or server (`L/vosviewer.ts`) | same view, expanded | `library-chart.html` | rare |

### Notes and maps ("Maps and notes" activity)

| # | Decision | What the person can do or see | State and evidence | Place | Mockup | Need |
|---|---|---|---|---|---|---|
| 31 | 0013 d.8; 0030 d.1; 0067 d.4 | List, read, edit and make notes | built, `R/views/map/NotePane.tsx`, `SidePanel.tsx`, `S/notes.ts` | side panel list + right pane | `map.html`, `map-notes.html` (agent draft) | daily |
| 32 | 0030 d.1; 0013 d.8 | Where a note lives: Free, Source, Claim, Cell | partly: free, source, cell (`SidePanel.tsx:11-15`, `S/notes.ts:53-61`); Claim is only in the legend | row icon + legend | `map.html`, `notes.html` | weekly |
| 33 | 0030 d.11 | "All notes" page: table (where, title, tags, links, in maps, written by, updated) | not built, `SidePanel.tsx:61` | "All notes" row, main area | `notes.html` | weekly |
| 34 | 0030 d.6, d.11 | Search and filters shared by table and graph (tags, where, written by, anchored to, date) | not built; there is no search of notes on any screen | that page | `notes.html` | weekly |
| 35 | 0030 d.6, d.12 | Notes graph: edges that say why, switch per kind, group by classifier or connections, resolution, points or cards, SVG | not built | that page, "Graph" | `notes.html`, `notes-graph.js` | rare |
| 36 | 0030 d.7, d.11 | From selected notes, a new map; open a note in a map | not built | Notes page; note menu "Open in map" | `notes.html` | rare |
| 37 | 0056 "A note's tags"; 0066 s.8 | Tags while making a note, suggested from tags used, keywords and themes | built, but as three fields: `R/views/notes/NoteTags.tsx` (reader only), `NoteFromAnswer.tsx:125-160`, `R/views/notebook/NoteDialog.tsx:134-174` | every "make a note" form | `note-tags.js` | weekly |
| 38 | 0030 d.2 | Change the tags of an existing note in Maps and notes | partly: shown as chips; changed only by typing YAML (`NotePane.tsx:150-160`) | no control decided | none | weekly |
| 39 | 0030 d.2 + amend. 1 | Tags held by id: exact match bound, the rest listed as free | not built, tags are text (`S/notes-tags.ts`) | tags field; where the "rest" list is shown is undecided | `notes.html` (tag marks) | rare |
| 40 | 0030 d.3; 0029 amend. 2 | Tag suggested by the agent, dashed until taken | not built: `tag-proposed` only in `M/` | tags field, Notes table | `agent.html:632`, `notes.html` | rare |
| 41 | 0030 d.4 | Offer a free tag to the Review queue | not built | no control decided | none | rare |
| 42 | 0013 d.8 | `[[links]]` between notes; a missing one offers to make the note | built, `NotePane.tsx:172-195` | note text | `map.html` | weekly |
| 43 | 0033 amend. | Backlinks from maps and notes | built, `NotePane.tsx:200-235` | foot of the note | `map.html` | weekly |
| 44 | 0033 amend. | Backlinks from claims and agent conversations | not built, `S/notes-tags-methods.ts:42` answers only map and note | same | `map.html` | rare |
| 45 | 0033; 0013 d.8 | Claim chip in a note, with four check states | not built here, `NotePane.tsx:21-35`; the shared chip and `ledger.claim` now exist (`R/ui/ClaimChip.tsx`) | note text, map card | `map.html` | weekly once claims are used |
| 46 | 0013 d.8 (D2) | Turn a note into a draft claim, link kept | not built, `ReaderShell.tsx:528` | note menu | `context-menus.html` | weekly once claims are used |
| 47 | 0013 d.8-9 | "Notes on this reference", New note | not built, `ReferenceDetail.tsx:241-249` ("no server method"; the server already finds them, `S/library-exclude.ts:53`) | reference details | `library.html` | daily |
| 48 | 0013 d.9 | "Used in": claims, maps, manuscripts | not built, `ReferenceDetail.tsx:259-267` | reference details | `library.html:305` | weekly |
| 49 | 0013 d.8 | Note on a claim, on a manuscript passage | not built and not storable: `packages/core/src/reference.ts:17-26` has no such type | 0013 says every view | `notes.html` (Claim) | weekly |
| 50 | 0013 d.8 | Mind map: text, groups, links, labels, minimap, keyboard, JSON Canvas | built, `MapCanvas.tsx`, `nodes.tsx` | canvas tab | `map.html` | weekly |
| 51 | 0013 d.8 | A note, image or file shown inside a map card | partly: drawn if the file already holds it (`nodes.tsx:195-245`); no control adds one (`useMap.ts:70-80` adds text and groups only) | canvas | `map.html` | weekly |
| 52 | 0013 d.8; 0033 | Add a reference or a claim to a map; "Change kind" | not built, `MapCanvas.tsx:33-34,188-190` | canvas tools, menu | `map.html` | weekly |
| 53 | 0013 d.8 | From a note card, "Open in reader" at the passage | not built, `nodes.tsx:225`; the reader already takes such an address | card | `map.html` | weekly |
| 54 | 0033; 0014 d.5 | Agent proposes nodes and connections on a map: Accept, Reject, count | not built, `MapCanvas.tsx:65-72` | card on the canvas, Agent button, menu | `map.html` | rare |
| 55 | 0030 d.9; 0013 d.8 | Agent proposes a note or a change of tags; the person accepts | partly: tool `propose_change` can target a note (`packages/harness/extensions/grounding.js`); no screen lists it | session card (0035); for tags undecided | none | rare |
| 56 | all-records D4 | Rename or delete a note in Maps and notes | not built (delete exists in the reader only) | undecided | none | weekly |
| 57 | 0013 d.8, as cut by 0024 | Import agent memories (Engram) as notes; "share with code agents" on a note or tag | not built: no match in `R/` or `S/` | no place decided | none | rare |

### References as typed anchors (0063)

| # | Decision | What the person can do or see | State and evidence | Place | Mockup | Need |
|---|---|---|---|---|---|---|
| 58 | 0063 d.2, d.10 | Make a note from an answer, a PDF passage, a cell or an output | built, `references.create` from `NoteFromAnswer.tsx:71`, `ReaderShell.tsx:317`, `NoteDialog.tsx:63` | each view, in place | `agent.html`, `reader.html`, `notebook-note-artifact.html` | daily |
| 59 | 0063 supersedes 0062 d.8 | "Make a reference" from a kept figure or table | built, `ReferenceDialog.tsx:52` | notebook output | `notebook-note-artifact.html` | weekly |
| 60 | 0063 d.3 | Types `file` (CSV rows, text lines) and `link` (URL) | types only (`reference.ts:68,121`); no producer | no place decided | none | rare |
| 61 | 0063 d.4; 0068 d.5 | Use a passage, figure or table in the manuscript from a picker | built, `R/viewers/manuscript/ReferencePicker.tsx`, `S/kq-references.ts:62-125` | editor Insert menu | `files-manuscript-references.html` | weekly |
| 62 | 0063 d.4; 0068 | The same for `note`, `cell`, `answer`, `file`, `link` | not built; how each looks is undecided | no place decided | none | rare |
| 63 | 0063 amend. 1 | "Cited in ..." on a note, warning before deleting a cited one | not built | note, delete dialog | none | rare |
| 64 | 0063 amend. 2 | Publish a note to a library, make it private, copy another project's note, see who answers for it | not built, no match in `S/notes.ts` | no place decided | none | rare |
| 65 | 0063 d.13, amend. 1 | Two notes on one passage grouped, not duplicated; same reference in two projects recognised | fingerprint only (`reference.ts:459`); nothing shown | no place decided | none | rare |

### PDF reader (a tab of the Library)

| # | Decision | What the person can do or see | State and evidence | Place | Mockup | Need |
|---|---|---|---|---|---|---|
| 66 | 0056 d.12-13 | PDFs as tabs beside Import; one column of pages, page, zoom, fit, find | built, `ReaderToolbar.tsx`, `PdfTab.tsx`, `ReaderPages.tsx` | Library views strip | `reader.html` | daily |
| 67 | 0056 "Hand moves...", "Figures..." | Tools Hand, Select, Highlight, Note, Area; click a detected figure or table | built, `ReaderToolbar.tsx:135-185`, `ReaderShell.tsx:75` | toolbar | same | daily |
| 68 | 0056 d.15 | Five highlight colours | built, `HighlightColours.tsx` | toolbar, card, editor | same | daily |
| 69 | 0056 d.8, d.14, "A note's tags" | Note card (read), editor with tags, delete with confirmation | built, `NoteCard.tsx`, `SelectionPopover.tsx` | popover on the page | same | daily |
| 70 | 0056 d.9, d.12 | Outline and "Notes on this source" | built, `ReaderAnnotations.tsx`; "Figures" and "Tables" rows unavailable (`:195-215`) | dock tab Annotations | same | daily |
| 71 | 0056 d.12 | Reference details and metadata editing beside the PDF | built, `ReaderReference.tsx` | dock tab Reference | same | weekly |
| 72 | 0056 d.7 | Scan without text: says so, annotate by region | built, `ReaderShell.tsx:655-665`, Area tool | page, status bar | same | rare |
| 73 | 0056 d.3 | After the PDF is replaced: moved / unresolved per note | built, `ReaderAnnotations.tsx:254-266` | chip on the row | same | rare |
| 74 | 0056 amend. 2 | State "needs review" with its reason | server only (`L/annotations.ts:385-434`); the row falls to the plain "Note" or "Highlight" chip, so an uncertain note looks certain | row chip | none | rare |
| 75 | 0056 amend. 3 | "N annotations are not current", re-anchor all | not built | "the reader says" | none | rare |
| 76 | 0056 amend. 1 | Refuse to delete an annotation in use, with the list of uses | not built, `S/annotations.ts:205-210` deletes at once | delete confirmation | none | rare |
| 77 | 0056 d.9, d.16 | Use a passage as evidence for a claim | not built, `SelectionPopover.tsx:92-105` | popover, selection menu | `reader.html` | weekly once claims are used |
| 78 | 0056 d.9 | Claim tab: statement, four checks, evidence | not built in the reader, `ReaderDock.tsx:25-66`; the Ledger page is | dock tab Claim | same | weekly once claims are used |
| 79 | 0056 d.9 | Review tab: comments on a PDF | not built and defined by no record in this group, `ReaderDock.tsx:22` | dock tab Review | tab only | unknown |
| 80 | 0056 d.9 | Agent beside the PDF: Explain a passage, conversation | partly: "Explain" starts one (`ReaderShell.tsx:495-510`); "Ask the agent about this", "Check against claim" and asking from a note are off (`ReaderReference.tsx:217`, `ReaderShell.tsx:510,534`) | dock tab Agent, menu | same | weekly |
| 81 | 0056 d.9 | Agent suggests a passage as evidence on the page | not built; status bar always counts them | page, status bar | same | rare |
| 82 | 0056 d.9 | Extract table | not built, `ReaderToolbar.tsx:208` | toolbar, table region | same | weekly |
| 83 | 0056; `context-menus.html` | From a note: Open in map, Copy link, Show backlinks | not built, `ReaderShell.tsx:517-527`; reason "backlinks are not built" is stale (row 43) | note menu | `context-menus.html` | rare |
| 84 | 0071 d.9-14 | Dark pages, and a control for the document's own colours | not built, no match for `pdfPages` | reader toolbar, Settings Appearance | `reader-dark-pages.html` (agent draft) | daily in dark theme |
| 85 | 0056 d.12, phase C | Open a project's PDF from Files in the reader | partly: server takes a path (0056 d.5); Files says "not yet available" (`R/viewers/pdf/PdfViewer.tsx:18`) | Files viewer | `files-media.html` not verified | weekly |

### Grounded conversation (0029)

| # | Decision | What the person can do or see | State and evidence | Place | Mockup | Need |
|---|---|---|---|---|---|---|
| 86 | d.1, amend. 10 | Grounded session; tick libraries and notes it answers from | built, `NewSessionMenu.tsx`, `GroundedScope.tsx` | New session menu, session header | `agent.html` | daily |
| 87 | d.3, d.10, d.11 | Numbered citations with card; stale and unresolved states; plain-words trace; "Cited in this answer" | built, `R/ui/Citation.tsx`, `GroundedAnswer.tsx` | answer | `agent.html` | daily |
| 88 | d.2, d.5; 0066 s.7 | "Not from the selected sources" and "Not found in..." | built, `GroundedAnswer.tsx:110-135` | answer | `agent.html` | daily |
| 89 | amend. 2026-11-24 | Citation opens the PDF at the passage, marked 8 s | built, `R/views/reader/passage-highlight.ts` | reader | none needed | daily |
| 90 | d.4, change 1 | A note made from an answer keeps "located, support not checked" | not built: only on the card (`Citation.tsx:66-68`) | "wherever a citation is shown"; on the note undecided | none | weekly |
| 91 | amend. 5; 0014 d.2 | `@` mention of a source or note to narrow the answer | hint text only, `Composer.tsx:182-185` | composer | hint only | weekly |
| 92 | amend. 13 | Same answer in the dock of other views, no note making there | built, `R/views/agent/SessionTranscript.tsx` | dock Agent tab | `agent-dock-grounded.html` | weekly |

Rules in force with no control of their own: map legend and connection names (0054 d.1-2), no count while migrating (0041 d.2), only a person accepts (0011 d.2), the file is saved with Ctrl+S (0033 d.5).

**Count:** 92 features: 35 built, 14 partly (74 included), 43 not built (15, 60, 65 and 91 included).

## 2. Overridden

| Earlier | Replaced by | What survives |
|---|---|---|
| 0011 d.4 "lives in the project's ... `keywords/assertions.jsonl`" | 0038 d.1 (accepted in 0011's amendment) | Declared and inferred stay apart; only a person accepts |
| 0013 d.9 / 0030 d.10 "library keeps only keywords", vocabulary local to a project or shared | 0038 d.1-2 | Third bullet, amended: note tags come from the project's **selection**. Shared vocabularies are gone: sharing a library shares its words. 0030's open question on shared scopes is void |
| 0030 d.10 implementation, versions, `unstable`, `overridden` | 0040 | Themes, reserved routes, proposed/confirmed, log |
| 0030 d.2 (tags by id) | delayed by 0066 s.8, then narrowed by 0030 amendment 1 (only an exact match is bound; a rename never changes a note by itself). This also replaces d.2's "a rename or merge there follows through to the notes" | Two kinds of tag, one field. Text until the Notes page |
| 0030 d.12 "A cluster is named from the vocabulary tags that dominate it" | 0030 amendment 2 "never stored or named by the application" | Grouping by connections, fixed seed, resolution; the view must say groups can change |
| 0030 d.1 `anchor`, `notes/` | 0063 (front matter is the reference), 0067 (`.kinquiria/notes/`) | One notes space, origin is a property |
| 0029 d.8 origin `agent:<session>#<message>` | 0029 amendment 1 + 0063 | The note stays marked as agent-written |
| 0029 d.8 text keeps a `[[ref:]]` link | 0029 amendment 2: citation is plain text, passage is the anchor | Only one cited passage can be the anchor; with several, the links are lost (section 4) |
| 0029 d.2 "retrieve before answering, enforced" | 0066 s.7: a label, not a block | Label |
| 0063 d.2, d.9, d.11 (separate reference file, `reference: R-id`) | 0063 amendment 1 | One file; d.3, d.5, d.8, d.10, d.12, d.13 stand |
| 0063 d.4 `{{cite:}}` | 0068: LaTeX macros | `{{cite:}}` only in the Markdown path |
| 0062 d.8, 0043 "Make a reference" | 0063 | It makes a note |
| 0056 d.1 `kind/ref/file` front matter | 0063 | One file per annotation, body is the person's words |
| 0056 d.1 "never to the shared library" | 0063 amendment 2: a source passage can be made public in the library | Private is the default |
| 0056 d.12 four dock tabs, notes in Reference | 0056 of 2026-11-03: five tabs with Annotations | Tab of the Library |
| 0056 d.13 Hand selects text | "Hand moves the page, Select selects text" | Hand is the default |
| 0056 d.14 "Tags are not drawn" | "A note's tags" (2026-11-03) | Card before editor |
| 0056 d.15 colours "the same in both themes because the page is white" | 0071 d.13: dark variant where contrast fails | Five names |
| 0033 Backlinks unavailable | 0033 amendment: live for maps and notes | Claims and conversations to build |
| 0039 d.6 "What can be cited today: nothing" | code and the owner's choice L61 (`odd/tasks/library-source-types-keyword-groups.md:116`); **no ADR records it** | Gaps for Discover and saved maps |
| 0013 d.8 Engram "bridge" | 0024: agent memory is its own store for every agent | "The rest of decision 8 stands"; whether the bridge survives as an extra is unclear (section 3) |
| 0013 d.9 "map generated as a tab" / Keywords-Map strip | 0013 d.25 as amended, 0041 d.1 | Four rows: Keywords, Review queue, Taxonomy, Vocabulary map |
| 0066 section 2 (notes page, graph, backlinks out of v1) | 0066 amendment of 2026-12-10 | Everything is due before release |

## 3. Contradictions

1. **Claim as a place for a note.** `D/0030-...md:47` "where it lives (Free, Source, Claim, Cell)" and `D/0013-...md:169` "notes on a claim, a reference, a notebook cell or a manuscript passage", against `D/0063-...md:30`, whose types have no claim and no manuscript passage. The later record wins on the format, but 0063 never says it drops them. **Owner must decide**: add two types, or drop "Claim" from legend, table and filter. The four-word legend also has no word for `answer`, `file`, `link` (`S/notes.ts:60` calls them Free).
2. **Deleting something in use.** `D/0063-...md:42` "deleting a cited note is warned about" against `D/0056-...md:133` "refused with the list of uses". Later prevails for annotations (refuse). For other notes only the warning exists, though both are the same file. **Owner must decide** one rule for all notes (0058 d.8a offers a principle: warn if reversible, refuse if not).
3. **Name of a group of notes.** `D/0030-...md:57` against `D/0030-...md:140`. Later prevails: no name. `notes.html` still draws "Group: fatigue, spectrum loading"; the mockup is stale. What the header of a group says instead is not decided.
4. **Graph engine.** `D/0013-...md:428` "All of them are drawn by one component, `GraphView`, over Cytoscape", and `:60` of 0030 the same, against the code: a hand-written SVG canvas (`GraphCanvas.tsx`) and no Cytoscape installed. No later record changes d.15 (0072 confirms ECharts). By the rule d.15 stands and the vocabulary map does not comply. To decide before the notes graph is built.
5. **Tags field.** `D/0056-...md:111` "The field is one component (`NoteTags`), used by every place that makes a note", against the code (row 37: one use, two copies). The record prevails; the code is wrong.
6. **Vocabulary tag or citation.** 0038 d.5 (`D/0038-...md:33`) counts "a note's tag or link" as a citation; L61 says free tags are not citations, and text tags are not scanned. So a note tagged "fatigue" does not bring it into the project, and is not in "Cited in". Resolved only when tags are by id (row 39).
7. **One act or two.** `D/0063-...md:29` "'Make a reference' and 'Make a note' are the same act from the person's side", against two buttons and two dialogs in the notebook (`NoteDialog.tsx`, `ReferenceDialog.tsx`), as the older mockup `notebook-note-artifact.html` draws. The later record favours one act; the mockup needs the owner's word.
8. **Engram and notes.** `D/0013-...md:177` import memories as note proposals and `:178` share a note with code agents, against `D/0024-...md:26` "Notes are not copied into it by default". 0024 supersedes only "the part that says Engram is only an optional bridge". **Owner must decide** whether row 57 is still wanted.
9. **"Reference" means two things.** 0009 and the Library's "References" view: a work. 0063: an anchored note. 0063 leaves it open (`D/0063-...md:76`). The manuscript picker lists "References" that are notes, the Library lists References that are works. **Owner must decide** the word.
10. **0041 against 0066's amendment.** 0041 forbids editing `vocabulary-migration.html`; not a feature conflict, only a stale mockup.

Stale statements on screen, not decisions: `VocabularyMap.tsx:58` and `:60`, `ReaderShell.tsx:527`, `ReferenceDetail.tsx:241` (rows 15, 17, 83, 47).

## 4. Incomplete

- **Author merges (26):** no list, no entry, no result. Not in `all-records.md`.
- **Vocabulary import (7):** a place to arrive, none to start; no source file or service chosen. Not in `all-records.md`.
- **Filter the Library by theme or keyword (22):** decided in one line, no control. Not in `all-records.md`.
- **Notes on a reference, Used in (47, 48):** drawn, unavailable, in no unit of `all-records.md`. The first is what a researcher would look for most.
- **Map tools for references, claims and notes, "Change kind", card to reader (51-53):** in no unit of `all-records.md` (C3 is only the agent's proposals). No record says how a person puts an existing note on a map.
- **Save the vocabulary map as a canvas (16), network drawing and exports (30), Engram (57), tags editing (38), inserting a vocabulary citation (21), "Open in reader" from Files (85), re-anchor all (75):** in no unit by name. G3 calls the cited-keyword half unbuilt; it is mostly built (20), what is missing is the entry (21) and Discover.
- **Rename and delete a note (56):** no state, no rule for map nodes and links that break.
- **Promotion of a free tag (41):** no control, no feedback of the decision to the note.
- **Tags that match nothing (39):** "listed for the person", no place.
- **A selection with several citations (0029):** makes an `answer` note; d.8's links to each passage have no form left.
- **Public notes (64):** no action, no mark on a note, no list of other projects' notes in the reader, no state when a library is read-only or withdrawn.
- **`needs review` (74):** no look and no act to settle it (accept the new place, choose among several, detach).
- **State carried by a note from an answer (90):** no look, and "until a person or a check changes it" has no act.
- **Keyword inference (6):** proposals arrive with no way in the UI to ask for them.
- **Review tab of the reader (79) and of the vocabulary docks:** drawn everywhere; no record of this group says what a review of a PDF, keyword or theme is.
- **Precision of model variants (9):** says "before they count in the Keywords view", without saying what "not counting" looks like for one a person accepted.
- **Rendering of five reference types (62), scope of `file`/`link` producers (60).**

`all-records.md` is right on A1, A2, B2-B4, C6, D1-D4. D3 does not say that `source-passage`, `figure` and `table` already render (61).

## 5. Pressure on shared surfaces

| Surface | From these records | Of which work today |
|---|---|---|
| Activity bar (8 entries) | 1: Maps and notes. The vocabulary and the reader sit inside Library | 1 |
| Library side panel (5 sections) | 4 rows, 2 with counts, 1 with a waiting chip | 4 |
| Maps and notes side panel | "All notes" row, 2 lists, legend of 4, "+" | all but the row and Claim |
| Library views strip | 1 tab per open PDF, on top of 4 | yes |
| Dock tabs | 22 drawn: Keywords 4, Review queue 4, Taxonomy 5, Vocabulary map 4, Reader 5 | 8: Keyword, Proposal, Theme, Keyword (taxonomy), Keyword (map), and the reader's Reference, Annotations and Agent (after Explain). The other 14 (Agent on four screens, Review and Claim on five) say they are unavailable |
| Reader toolbar | 15 controls (13 buttons, page field, colour), +1 for document colours | all but Extract table |
| Canvas toolbar | 6 tools + Agent | 4 |
| Notes page (to come) | 2 views, New note, search, 5 filters, 7 columns; graph: 5 groupings, 4 edge switches, 2 looks, resolution, export, detail panel | none |
| Context menus | PDF selection 6 + submenu 2; note 8; map node 8; canvas background 6; edge 3 | PDF 5, note 3, node 6, canvas 3, edge 3 |
| Status bar | Reader 3 items; Maps 4; vocabulary 2-3 per view; plus shared kernel, environment, Tasks, Sandboxed | yes |
| Notifications | none decided here. Agent tasks (4, 6, 13) use Tasks. No match for a rule on proposals waiting | - |
| Settings | 1 to come: `appearance.pdfPages`. A kind of work "Vocabulary proposals" is mentioned as needing a mockup (`D/0011-...md:31`) | none |
| Start screen | none | - |
| Dialogs and popovers | term, keyword, theme, delete theme, accept pair, accept theme, new map/note, leave, connection label, note from answer, note from cell, reference from output, selected passage, note card | 14 |

## 6. What can be merged or hidden

**Same thing under several names or places**
- Note, annotation, highlight, reference (anchor), "Make a note", "Make a reference", "Add note", "New note": one object since 0063. One verb and one form (title, words, tags, where it is anchored) could serve rows 37, 58, 59 and 47.
- "Notes on this source" (reader), "Notes on this reference" (details), All notes filtered by source, Source notes in the side panel: one list with a filter.
- "Cited in", "Appears in", "Used in", "Backlinks", dependants before deleting (17, 20, 43, 44, 48, 63, 76): one question, "where is this used?", which 0063 d.12 already derives from one index.
- Keywords, Review queue, Taxonomy, Vocabulary map: one subject. Four rows can be one "Vocabulary" entry with four modes and one waiting count; needs the owner, because 0013 d.25 fixes the four rows.
- Proposals wait in four places: Review queue, session cards, map cards, dashed tags.
- Three drawn graphs: vocabulary map, notes graph, bibliometric networks. 0013 d.15 already asks for one component. The mind map is a different thing and stays apart (`D/0030-...md:60`), but both are called "map".
- Agent dock copies on Keywords, Review queue, Taxonomy and map are placeholders of the one agent dock.

**Can sit behind one step** (judgement; nothing here forbids it): probes and packet, histories, provenance split, Excludes and reserved routes, threshold and legend of maps, status-bar text-layer item, denominators in a foot line (kept visible, short), Area tool, precise locators.

**Tabs empty on every screen:** Review and Claim in the vocabulary docks. No record of this group gives them content there; only parity with the mockup holds them.

**What the records say must not be hidden or removed**
- "Nothing is left out and nothing is invented" (`D/0033-...md:25`), and `D/0066-...md:45` "Every element of these that a mockup draws stays drawn in the unavailable state". A simpler layout must therefore change the mockups first, and these records with them.
- "Only a person accepts" (0013 d.9); "No silent expansion" (0011 d.3); "A table without its denominator is not produced" (0011 d.11).
- "never drawn silently or dropped" for notes that lost their place (0056 d.3); row 74 breaks this today.
- "Passage located. Support not checked." and "The wording stays visible wherever a citation is shown" (0029 d.4, change 1); unresolved and ungrounded lines (0029 d.2-3).
- "colour is never the only sign" (0056 d.15); tag kinds "told apart in the interface by more than colour" (0030 d.2).
- "The Selected passage panel keeps the evidence action, visible and off (owner request L135)" (0056 d.16).
- Read-only controls "shown disabled with the reason in words" (0038 d.3); "the UI says where it is cited" (0038 d.5).
- Tool names, handles and query syntax must **not** appear (0029 d.11): in favour of simplicity.
- 0030's own way out: "The graph does not help find anything on the owner's notes: keep the filters and clouds, drop the graph" (`D/0030-...md:117`), and "free tags are almost never promoted: drop the offer" (`:116`). Table and filters can come first.

**Not verified:** nothing was run; 0029 d.6-7 and d.9 were only seen in code or tests; `files-media.html` was not opened; mockup coverage was read as text, not as pictures.
