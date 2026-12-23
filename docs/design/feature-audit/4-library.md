# Group 4: library and literature

Read in full: ADR 0005, 0007, 0008, 0009, 0010, 0018, 0019, 0020, 0021, 0027, 0028, 0031, 0032, 0036, 0047, 0057, 0058, 0070, and ADR-0013 d.9, d.16, d.18, d.19, d.20, d.25. Parts of 0055 and 0066 where cited.
Paths: `V` = `packages/workbench-app/src/renderer/views`, `UI` = `packages/workbench-app/src/renderer/ui`, `S` = `packages/workbench-server/src`, `D` = `docs/decisions`, `T` = `odd/tasks/library-source-types-keyword-groups.md`.
"Built" means the code is there. Nothing was run, so no behaviour was observed.

## 0. ADR-0013 decision 25: the owner's choices about the Library side panel

Exact text (`D/0013-desktop-workbench.md:358`):

- Decision, 2026-10-26: "**Discover is its own section of the Library side panel, not an entry under Vocabulary.** Decided by the owner on 2026-10-26, who asked to change the design. The side panel of the Library activity has a **Discover** section, with the row *Search literature*."
- Amendment, 2026-10-30: "the sections are ordered *Libraries*, *Vocabulary*, *Discover*, *Saved searches*, so the vocabulary sits next to the libraries it describes and Discover sits next to the searches it saves."
- Amendment, 2026-10-31 (L78): "the vocabulary map is not a tab of Keywords. The Vocabulary section of the Library side panel lists four rows, in this order: *Keywords*, *Review queue*, *Taxonomy* and *Vocabulary map*, and each is a view with its own route […] The Keywords | Map view tab strip is gone".

Owner's later words, in the task log, **not written into any ADR**:

- L22 (`T:77`): "el discover y las busquedas guardadas deberian estar juntos y el vocaulario cerca de las librerias, para que tenga un orden mas coherente ese panel lateral" (source of the 2026-10-30 amendment).
- S14 (`T:19`): "…estas se agregan en un apartado, tal vez necesitemos un nuevo espacio de documentos en revision en la barra lateral, y desde ahi solo pasan a la biblioteca de forma manual, y todo lo importado desde pdf o desde archivos de bibliografia van hacia ahi" (origin of the **Imports** section).
- L112, 2026-11-02 (`T:197`): "la seccion de vocabulario deberia ir pegada a la seccion de libraries". The log's own gloss: "order is now Libraries, Vocabulary, Imports, Discover, Saved searches (mockup changed at the owner request; refines L22)".

**In force on screen:** Libraries, Vocabulary, Imports, Discover, Saved searches (`V/library/LibrarySwitcher.tsx:203,302,355,382,395`; `library-sidepanel.js:25,42,51,57,63`). That is five sections; the ADR names four.
**What a new layout must respect unless the owner changes it:** Vocabulary directly after Libraries; Discover next to Saved searches; Discover not inside Vocabulary; the map as its own row and not a tab; the four Vocabulary rows in that order. The Imports section was the agent's reading of a tentative "tal vez", and its name was left open (L100, `T:182`), so it is the freest to move.
Also in force: `identity.md`, Side panel counts: the panel is "drawn the same in every Library view", and "Only what waits for a person uses the teal chip".

## 1. Features in force that reach the screen

Frequency is my judgement.

| # | ADR + d. | What the person does or sees | State and evidence | Place in the records | Mockup | Use |
|---|---|---|---|---|---|---|
| 1 | 0013 d.18, 0009 | Pick one library or all; name, count, lock, state | built `V/library/LibrarySwitcher.tsx:203-298` | side panel, Libraries | library.html | daily |
| 2 | 0013 d.18 | Library column in the table; copy the qualified reference | built `V/library/LibraryTable.tsx` (lib-chip), `ReferenceSummary.tsx:55-72` | table, dock | library.html | weekly |
| 3 | 0013 d.18 | Libraries tab: new, add folder, rename, remove from list | built `ManagerContainer.tsx`, `ManagerDialogs.tsx` | Libraries tab | library-manager.html | rare |
| 4 | 0013 d.18 | Show a library in the file manager | not built, drawn unavailable `LibraryManager.tsx:114-116` | Libraries tab | library-manager.html | rare |
| 5 | 0013 d.18 | Set the order this project reads, read-only, share ("recorded, not enforced") | partly: buttons, switch and select built `ResolutionPathEditor.tsx:74-95`; no row drag found | Libraries tab, pane | library-manager.html | rare |
| 6 | 0009 | Real sharing and access control between people | not built; "remain open" `D/0009…:76` | no place decided | none | rare |
| 7 | 0013 d.9, 0027 | Reference table with text filter, all libraries | built `LibraryTable.tsx`; query port `packages/library/src/source-query.ts` | References tab | library.html | daily |
| 8 | 0027 d.2-3 | Filter by year, attachments, searchable; sort by year; citations column | not built: five controls drawn unavailable `LibraryTable.tsx:110,121,129,150,261`, though the port already has `year`, `hasPdf`, `searchable`, `citations` | table toolbar | library.html | daily |
| 9 | 0013 d.9 | Reference detail: authors with ORCID, venue, IDs, abstract, keywords, citation count with provider and date | built `ReferenceDetail.tsx:60-225` | dock, Reference tab | library.html | daily |
| 10 | 0013 d.9 | Notes on this reference; claims, maps and manuscripts that use it; "Has claims" filter and Claims column | not built: `ReferenceDetail.tsx:241,259-267`, `LibraryTable.tsx:137,285` | dock, table | library.html | weekly |
| 11 | 0013 d.9 (mockup) | Copy citation; refresh citation counts; Ask the agent about this | not built `ReferenceDetail.tsx:74,189`, `ReferenceDock.tsx:129` | dock | library.html | weekly |
| 12 | 0057 | Edit an accepted reference; "Typed by you" per field | built `ReferenceEditor.tsx`, `ReferenceDock.tsx:45-90` | dialog from dock, or double click | reference-editor.js | weekly |
| 13 | 0057 d.6 | See the history of edits and the original value | not built on screen: no renderer match for `library.source.history`; server method exists | **no place**: "The mockup has no history view yet" | none | only for audit |
| 14 | 0058 | Remove… → Exclude (with Undo) or Delete… | built `RemoveMenu.tsx:187-300` | dock foot, modal | remove-dialogs.js | rare |
| 15 | S14, 0058 | Documents to review: edit, add to library, discard, open PDF | built `ImportsInbox.tsx` | side panel, Imports | imports-inbox.html | weekly |
| 16 | 0013 d.19 | Import a folder of PDFs: setup, count, progress, cancel, resume, review with candidates | built `FolderImport.tsx`, `ImportReview.tsx:133-281`, `IdentifyFile.tsx` | Import tab | folder-import.html | weekly |
| 17 | 0013 d.19 | "Look up DOIs online" during a folder import | not built: switch fixed off `FolderImport.tsx:104-122` | Import tab | folder-import.html | weekly |
| 18 | 0036 (amended) | Review rows while the import is still running | not built; waits for per-file rows from the server | Import tab | folder-import.html | rare |
| 19 | 0013 d.9, S14 | Import a .bib file | built `LibrarySwitcher.tsx:96-111` | side panel "+" menu | library.html | weekly |
| 20 | S13 (owner), mockup | "Add a reference…" by hand | not built `LibrarySwitcher.tsx:160` | side panel "+" menu | library.html | weekly |
| 21 | 0005, 0010 d.2 | Decide an import conflict (same DOI, different title) | not built: "Conflict review has no view yet" `V/discover/ImportReport.tsx:39`. Only folder-import ambiguity has a screen (row 16) | **no place** | link only | weekly |
| 22 | 0005 | Merge two duplicate references, or split a wrong merge | not on screen: `packages/library/src/identity-ops.ts:73` has no caller outside its package | **no place** | none | rare |
| 23 | 0010 d.4-7, 0028 | Get full texts, one or all: counts by outcome, "Open these yourself", attach a file | built `FullTexts.tsx`, `FullTextBlock.tsx`, `FullTextAction.tsx` | toolbar dialog; dock block | library.html | weekly |
| 24 | 0028 d.4 | A browser window for a robot check; Skip this site | built `FullTexts.tsx:94-117`, `S/browser.ts` | dialog + OS window | library.html | weekly |
| 25 | 0070 | Publisher rules used by themselves; own rules as files | built in code (`packages/harness/publisher-profiles/*.yaml`, `S/fulltext.ts:60-76`, `packages/discovery/src/publisher-profile.ts`); 3 of 6 have `verified: null` | "The app has no editor for them" `D/0070…:68` | none | rare |
| 26 | 0070 d.1 | A rule file with an error is reported with path and reason | partly: `console.warn` only `S/fulltext.ts:74`; no renderer match | no place decided | none | rare |
| 27 | 0010 d.2, note 2026-12-23 | Enrich one reference or the whole library by DOI; "Not enriched" until asked | built `Enrichment.tsx`, `LibraryTable.tsx` (onEnrich) | dock block, toolbar dialog | library-enrichment.html (agent draft) | weekly |
| 28 | 0010 d.2 | Enrichment runs by itself on every new entry; by other IDs; by title as a proposal; ORCID, affiliations, references | not built `D/0010…:122-123` | no place for a title proposal | none | daily, unseen |
| 29 | 0007, 0013 d.9 | "Searchable": full text, abstract only, not indexed | built `LibraryTable.tsx:10,224` | table column | library.html | weekly |
| 30 | 0018, 0013 d.9 | Search index: state, coverage, languages, Rebuild; download the language model with consent; prepare passages | built `V/settings/Tools.tsx:100-475` | Settings → Tools | settings-tools.html | rare |
| 31 | 0008, 0013 d.9 | Discover, Ask the agent: question, options, plan, run, results | built `V/discover/AskMode.tsx`, `AgentPanel.tsx:291-371` | Discover | discover.html | weekly |
| 32 | 0010 d.8, 0013 d.9 | Discover, From sources: drop files, expand by references or citations with a budget | built `SourcesMode.tsx` | Discover | discover.html#sources | weekly |
| 33 | 0008 d.2, 0013 d.9 | Discover, Build the query from concepts | built `BuildMode.tsx` | Discover | discover.html#build | weekly |
| 34 | 0047 d.2-3 | Discover, Citations: works citing the library, ranked, with date and limits | built `CitationsMode.tsx`, `S/discover-expand.ts:13-14,156` | Discover, 4th mode | discover-citations.html | weekly |
| 35 | 0013 d.9 | Judge a result relevant / not / unclear beside the agent's proposal; import or skip | built `ResultPanel.tsx:458-497`, `SearchResults.tsx` | row, dock Result tab | discover.html | weekly |
| 36 | 0008 d.5 | Which providers answered, failed, were limited | built `SearchResults.tsx:20`, `Progress.tsx`, `AgentPanel.tsx:66-105` | results line, dock | discover.html | weekly |
| 37 | 0008 amend. 2 | "Not verified live" for a provider never tested live | partly: sent (`S/methods.ts:878`), no renderer match for `liveCheck` | Discover, "needs a mockup" | none | rare |
| 38 | 0013 d.9 | Saved searches: open one and run it again | built `LibrarySwitcher.tsx:395-420`, `useBuild.ts:254-268` | side panel | library-sidepanel.js | weekly |
| 39 | 0013 d.9 | **Save** or remove a saved search | not built on screen: no renderer match for `discover.saved.save` or `.remove`; "the mockup has none" `D/0013…:15` | **no place** | none | weekly |
| 40 | 0031, 0013 d.9 | Bibliometrics: ten blocks, filters, counts, table data, JSON export | built `Bibliometrics.tsx`, `BibliometricsWorks.tsx`, `BibliometricsCountries.tsx` | Bibliometrics tab | library-bibliometrics.html | weekly |
| 41 | 0013 d.9 | Networks: co-authorship, keywords, citation, co-citation, coupling; full or fractional | built `BibliometricsNetwork.tsx:10-14,123-159` | Bibliometrics tab | library-bibliometrics.html | weekly |
| 42 | 0013 d.9 | VOSviewer views: overlay by year or citations, density, clusters with recorded seed, title/abstract terms | not built: no renderer match for `density`, `overlay` or `cluster` | Bibliometrics | none found | rare |
| 43 | 0013 d.9 | Export any network to VOSviewer | not on screen: `packages/library/src/vosviewer.ts` exists; no renderer match for `vosviewer` | no control decided | none | rare |
| 44 | 0013 d.9 | Expand any chart and export SVG, PNG, PDF, CSV with caption | partly: year chart expands in place; exports are JSON only (row 40); SVG only on the Vocabulary map `VocabularyMap.tsx:526-544` | chart, main area | library-chart.html | weekly |
| 45 | 0031 | Refresh provider snapshots | not built `Bibliometrics.tsx:637-643` | Bibliometrics | library-bibliometrics.html | rare |
| 46 | 0008 d.4, 0047 q1 | Provider keys: set, replace, remove, test | built `V/settings/Sources.tsx` | Settings → Data sources | settings-sources.html | rare |
| 47 | 0047 d.6 | Each provider's licence, terms, privacy links and date checked | not built: no match for `termsUrl`, `privacyUrl`, `termsVerified` | no place; naturally row 46 | none | only for audit |
| 48 | 0032 d.2 | Readers of PDFs installed on demand (GROBID) | partly `Tools.tsx:58,560`; no manifest, no loader | Settings → Tools | settings-tools.html | rare |
| 49 | 0032 amend. 1-2 | Which reader is used for what, with its measurement; "N regions not classified" | not built: no match in `packages/harness/src/lowfi-provider.ts`; "need a mockup from the owner" `D/0032…:79` | Settings → Tools; second has no place | none | only for audit |
| 50 | 0032 d.7-8 | Send a document or page region to a remote reader, with a stated grant | not built | no place decided | none | rare |
| 51 | 0010, 0020, 0047 d.4 | See that a library reference is flagged retracted | not built: no renderer match under `V/library`; only Discover's result says it (`ResultPanel.tsx:111`), though `source-query.ts:28` has `retracted` | **no place** | none | daily, passive |
| 52 | 0020 amend. 1 | "Retraction last checked: date, provider" or "not checked" | not built | per source; no screen named | none | rare |
| 53 | 0020 d.3-4, amend. 3 | Retraction proposal with the claims and passages that rest on it; accept or reject with a reason | not built; ledger side exists (`packages/ledger/src/engine.ts:1931`) | no place decided | none | rare, critical |
| 54 | 0020 d.1, d.5 | Put a saved search on a schedule; last successful run; "runs only while the app is open" | not built: nothing re-runs a saved search | no place decided | "3 new" chip only | weekly |
| 55 | 0020 d.2, amend. 2 | Review what is new, grouped by saved search, and admit by hand | not built | no place decided | none | weekly |
| 56 | 0020 d.6 | Notice when a watch finds something or a provider failed | not built: the bell is disabled `UI/TitleBar.tsx:75` | notification centre | notifications.html (general) | weekly |
| 57 | 0019 d.1 | Write a review protocol: question, criteria, providers, fields, reviewer rule; versions | not built | no place decided | none | rare |
| 58 | 0019 d.2, amend. 1 | Screen: include / exclude / unclear, stage, criterion, quote | not built; Discover's judgment is the base (row 35) | extends Discover's judgment | none | daily during a review |
| 59 | 0019 d.3 | Resolve a disagreement with a reason | not built | no place decided | none | weekly during a review |
| 60 | 0019 d.5 | Extraction table: value, quote, state (proposed, confirmed, overridden, not reported) | not built | no place decided | none | daily during a review |
| 61 | 0019 d.6-7 | PRISMA flow and report, each number opening its records | not built | no place decided | none | rare |
| 62 | 0021 d.1-5 | Results per review and per field: recall, precision, cost, failed cases | not built | **no place, and never says it is an app screen** | none | only for audit |
| 63 | 0021 d.6, 0019 amend. 3 | "Not measured", or set, date and model, beside "model as second reviewer" | not built | protocol setting | none | rare |

### Screens the three large records need

**0019 Systematic review.** One activity-level object, "a review", with four steps:
1. *Protocol*: a form with version history (57, 63).
2. *Screening*: one work at a time or a list, reusing Discover's results table and its judgment buttons, plus a criterion picker, stage switch and quote (58). Conflicts are a filter here, not a page (59).
3. *Extraction*: a grid of works by fields, opening the reader at the quoted passage (60).
4. *Flow and report*: the diagram and export (61).
A researcher without a review needs none of it, so it should appear only once a review exists. **Entry point: undecided.** Fits: a row under Discover, or "New…".

**0020 Watching.** No new page is strictly needed:
- a "Check for new works" control and last-run line on a saved search (54);
- a "New" group in Discover's results, by saved search (55);
- a retraction mark on the row and in the reference dock (51, 52);
- one dialog for the retraction proposal with its impact (53);
- notifications (56).

**0021 Measurement.** Developer work first (`experiments/`, frozen sets). The only surface the records force into the app is the figure or "not measured" beside the model-reviewer setting (63) and a readable result behind it. One read-only page reached from there would do.

**Count:** 63 features: 26 built, 5 partly, 32 not built.

## 2. Overridden

| Earlier | Replaced by | What survives |
|---|---|---|
| 0013 d.25 "Discover" under Vocabulary; Map as a tab of Keywords | 0013 d.25 amendments 2026-10-30 and 10-31, L78, then L112 | See section 0 |
| 0013 d.18 Same work view, copy between libraries | L115, already written into d.18 (`D/0013…:261`) | "The same DOI in two libraries is two rows"; the first library's record is shown |
| 0013 d.18-19: an import goes straight into the chosen library | S14: everything imported from PDFs or bibliography files waits in Documents to review; 0058 builds on it | Destination select, outcomes, resume, cancel. **ADR-0013 was never amended** |
| 0036 d.2 (Resume/Cancel difference) | 0055 d.2 | 0036 d.1; review while running becomes work to build |
| 0009 "start with a single library" | 0009 Implementation (#191) | Identity shape and rules 1-5 |
| 0009 JSON path file; 0013 d.18 "writes the project's `libraries.json`" | 0025: `project.yaml` | The editor itself |
| 0057 d.9 (only a new keyword could be typed) | 0057 d.9, changed 2026-11-02 | "Removing or retracting a keyword is still not possible from here" |
| 0010 "expansion not done"; 0008 "planned" providers | Implementation notes 2026-12-10 | Bounds: depth, budget, acceptance by a person |
| 0007 engine undecided; 0018 LanceDB candidate | 0018 d.8-13 | 0007's contract: `no_evidence`, `degraded`, hits with a locator |
| 0032 d.6 fusion of several readers | 0032 amendment item 3: one reader per purpose | Router, caption filter, provenance |
| 0066 "What stays out" (enrichment, 0019, 0020, charts) | 0066 amendment 2026-12-10 | Its settlements "stand where no later record says otherwise" |
| 0008 judgment `relevant/not_relevant/unclear` as its own store | 0019 amendment 1: "One screening record, not two" | Discover's flow; the words need mapping (section 3, C5) |
| 0031 design-sample notices | 0031 table | All ten blocks and the layout |

## 3. Contradictions

**C1. OpenAlex without a key: owner must decide.**
- 0047 d.1 (`D/0047…:25`): "Without a key the walk refuses … and the Discover view shows that refusal".
- 0066 settlement 6 (`D/0066…:64`): "The request goes unsigned, with reduced limits, and Settings > Sources says so. ADR-0047 d.1 … is not applied in the first version".
- By the later-record rule 0066 prevails. **The app does both**: Expand and Citations refuse (`S/discover-state.ts:541`, `S/citations.ts:294`; text at `CitationsMode.tsx:78`), while Settings says "works without a key" (`Sources.tsx:264`).
- Why the owner: 0047 rests on the claim that keyless calls no longer work, and that was not checked here. The person sees two opposite statements today.

**C2. Enrichment: automatic or on request. The record is clear, the build is behind.**
- 0010 d.2 (`:23`): "Enrichment always runs"; Option B "Enrich only on explicit request" was rejected.
- 0010 note 2026-12-23 (`:122`): "It runs when the person asks … That part is still to build."
- d.2 prevails. For the interface this matters: once automatic, the toolbar button and per-reference button become a retry, not a daily action.

**C3. Look up DOIs: off by default, against enrichment that always runs. Owner must decide.**
- 0013 d.19 (`:273`): "*Look up DOIs online*. It is **off by default** and needs a network grant".
- 0010 d.2, accepted 2026-12-10: always queries the configured databases.
- Later record: 0010. If it applies, the switch has no purpose. No record says so.

**C4. Where a retraction lives. Can be reconciled; confirm with the owner.**
- 0047 d.4 (`:31`): "Retraction is a check in the ledger … dated, scoped `verification_check`".
- 0020 d.3-4 (`:32-34`) and constraint 2: "A provider claim is not a ledger fact"; a change creates a **proposal** a person accepts.
- 0020 was amended later (2026-12-10) and prevails on what the person sees. Whether the check is also written as a ledger check, and shown on the Ledger page, is not said. 0047 q4 (at import, scheduled, or both) is still open.

**C5. Words for the same act.** 0013 d.9: `relevant / not_relevant / unclear`; 0019 d.2: `include / exclude / unclear`. 0019's amendment asks for one record but does not say whether everyday Discover changes its words. Relevance to a question is not eligibility under a protocol. Owner must decide the wording.

**C6. Side panel sections.** ADR-0013 d.25 lists four; owner's L112 and S14 give five. The owner's later words prevail; the ADR needs an amendment.

**C7. Who picks the library, and when.** 0013 d.18 (`:262`): "Every import asks where it goes". S14: documents pass to a library only by hand, later. The app asks **twice**: at setup (`FolderImport.tsx:76-98`) and at "Add to library…" (`ImportsInbox.tsx:303`). S14 is later. The setup choice may still serve the "already in the library" count; its full role was not verified.

**C8. Remote readers.** 0032 d.8 allows a remote processor under a grant; the settings text says "nothing is uploaded" (`Sources.tsx`, GROBID row). True today, false once row 50 exists. Not a conflict of records.

Stale lines in `odd/tasks/all-records.md`:
- G8 lists "Publisher profiles (ADR-0070)" as unbuilt; the engine, loader and six profiles exist. Left: three unverified profiles and a visible error (26).
- G8 lists "bibliometric charts"; the dashboard and networks exist. Left: rows 42-45.
- **Missing from it entirely:** saving a search (39), import conflicts (21), merge and split (22), edit history (13), a retraction mark in the library (51), VOSviewer export (43), table filters (8), Add a reference by hand (20), notes on a reference and "Used in" (10; B3 covers claims to notes only), provider terms (47; only as "what ADR-0047 takes").
- G2 does not mention the automatic run's effect on the two buttons.

## 4. Incomplete

| Feature | Missing |
|---|---|
| Saved searches | No way to create, rename or remove one, yet 0020 is built on them. The owner reserved this (L31, `T:86`): "falta la salva de los resultados de busqueda, pero ahi quiero hacer y proponer nuevos cambios en general para el discovery". I found no later entry with that proposal. **Ask before redesigning Discover** |
| Watch | Where the schedule is set; intervals; the cap and the "older than N days" grouping (named under Negative, no numbers); how to stop one; where the last failed run shows |
| Retraction | Mark in table and dock; where proposals queue; how to undo an accepted one |
| Systematic review | Entry point, name in the interface, tabs, relation to Discover runs, end state, exports. Two people need collaboration (0019, Negative) |
| Measurement | Whether it is an app screen at all |
| Import conflicts | Queue, screen, actions. A natural home is Documents to review |
| Merge / split | No entry point, although 0005 requires reversible corrections |
| Edit history | Server ready, "No view of it is drawn yet" (0057 d.6) |
| Enrichment by title | "only to *propose* candidates": no place for the proposal |
| Disagreement between providers | 0010 "lists the disagreements"; no screen named, no view found |
| Sharing | The select records a value with no effect |
| Processors | Routing choice "need a mockup from the owner"; re-reading an already imported PDF is undecided (0032, slice 1) |
| Full-text rules | Where a broken file is reported |
| Drop from anywhere | `onDrop` exists only in Discover's sources mode (`SourcesMode.tsx:86`) |

## 5. Pressure on shared surfaces

| Surface | Today | These records add |
|---|---|---|
| Activity bar | 7 activities + Settings | 0 decided; systematic review is the only candidate, and should not take one |
| Library side panel | 5 sections, 7 fixed rows, plus libraries, document types and saved searches | up to 3: reviews, retraction proposals, import conflicts |
| "+" menu | 3 entries, 1 dead | 0 |
| Library tabs | 4 (References, Bibliometrics, Libraries, Import) + 1 per open PDF; other views have their own strip or none | 0 decided; up to 4 for a review if done as tabs |
| Discover modes | 4 | 1 (new from watches), or none if it is a filter |
| Dock tabs | Library 4 (Agent, Reference, Review, Claim); Discover 4 (Agent, Result, Review, Claim). In the References dock 3 of 4 are unavailable; in Discover's 2 of 4 | 0 |
| Reference dock sections | 6: identity, abstract + keywords, full text, enrichment, notes, used in | 3: retraction check, edit history, disagreements → 9 |
| Table toolbar | 9 items: filter, 4 chips, count, sort, 2 icons; 5 are unavailable | 1 to 2 (retracted, not enriched) |
| Table columns | 9 | 1 (retraction mark), better inside the title cell |
| Dialogs | full texts, enrich, edit, remove/delete, 4 or more for libraries | 3: retraction proposal, conflict, schedule |
| Notifications | bell disabled; 5 kinds in Settings | 3: new works, provider failed, retraction |
| Status bar | Tasks count, no list | 0 new items; 4 kinds of task (watch, retraction check, automatic enrichment, document readers) |
| Settings | Data sources: 3 sections. Tools: 4 sections | 4: watch schedule, provider terms, reader routing, remote-reader grant |
| Start screen | nothing | nothing decided |
| Context menus | import on a folder in Files (built, `FilesShell.tsx:356`) | 0 |

## 6. What can be merged or hidden

**Same thing under two names, or one entry for several** (proposals, not decisions):
1. **"Complete this library".** Get full texts, Enrich references, Look up DOIs online, Refresh citation counts and Refresh provider snapshots are five buttons for "ask the databases for what is missing". One entry with one progress list would do; automatic enrichment removes most need for it.
2. **"To decide", one inbox.** Documents to review (15), import conflicts (21), title matches (28), retraction proposals (53), watch results (55), screening disagreements (59) and the vocabulary Review queue all mean "waits for you". One place with filters, or one count, beats six rows. Caution: the log separates vocabulary proposals from documents (L99, `T:181`, an agent note, not the owner's words), and d.25 fixes *Review queue* as a Vocabulary row, so merging needs the owner's word.
3. **"Add…", one door in.** Add a reference, .bib, folder of PDFs, drop in Discover. The Import tab need not be permanent: it is used while importing.
4. **Saved searches + watch + Discover.** A watch is a saved search with a schedule. No separate "Watches".
5. **Screening = Discover's judgment** (0019 requires it).
6. **From sources and Citations** both walk citations from the library; the difference is direction and starting set. Merging modes touches Discover, which the owner reserved.
7. **Libraries tab** is setup, rarely used. It could open from "Manage libraries" instead of being a permanent tab.
8. **Move behind a disclosure:** qualified ref and other IDs, enrichment provenance, edit history, last retraction check, provider coverage, run details.
9. **Dead controls dominate.** `LibraryTable` and `ReferenceDetail` together carry 13 distinct unavailable controls or cells. Hiding them until built would simplify most, but CLAUDE.md rule 1 and 0066 (`:45`, "Nothing is removed from a screen") forbid it. **Only the owner can lift that.** Five of the 13 (row 8) look close to working, because the query port already has the fields; the `library.sources` options are what is missing.

**The records already ask for restraint.** 0013 d.9 (`:203`): "Scope options, budgets, stage details and per-result reasons sit behind a disclosure, a popover or the row's detail pane, available on demand but not on screen by default. The always-visible summary is one line with the denominators." And `:184`: "Keywords, concepts and themes come before authors."; `:221`: "Retrieval coverage is shown where results are used, not in a view of its own."

**Must NOT be hidden, dropped or softened:**
- 0005: "Zero returned references does not mean the paper has no citations"; "Missing resolution remains visible."
- 0007 d.4: "No retrieval is a visible outcome."
- 0008 d.5: "Coverage is declared … Empty results are not evidence of absence."
- 0009 rule 5: "Conflicts stay visible."
- 0010 amendment 1: an entry not yet enriched "says "not enriched""; what it lacks "is unknown, not absent".
- 0010 d.8: "Reaching a candidate is not relevance."
- 0013 d.19: "one row per file, nothing dropped"; "Each outcome has an icon and a word, never colour alone".
- 0013 d.9: an exported figure "never leaves the app without its *n*".
- 0013 d.20: offline is said as "*offline*", "never an error that looks like an empty answer".
- 0019 d.5: a cell with an invalid locator "is shown as invalid, not hidden"; d.2: `unclear` "is never rounded to `include`".
- 0020 amendment 1: "reads "not checked", never "not retracted""; d.1: a failed provider "is reported as failed, not as "nothing new""; amendment 2: "Nothing enters the library by itself."
- 0021 d.5: "No single headline number."
- 0028 d.4: the person passes a robot check themselves; the app never does.
- 0031: "This ADR is not permission to omit controls, simplify charts, redesign References, replace the dock".
- 0032 d.8: "the interface states that the document leaves the machine".
- 0047 d.2: a citation ranking "must not be presented as a relevance verdict".
- 0058 d.7: "The person's notes are never deleted"; delete refuses when the ledger rests on the reference.

## Not verified

No app run, no tests, no screenshots, no network. Mockups were searched and partly read, not compared pixel by pixel. Whether keyless OpenAlex works today is unknown. Whether the agent's trace shows `weak` and `degraded` per retrieval (0018 d.11) belongs to the agent group and was not checked.
