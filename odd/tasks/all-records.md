# Every accepted record implemented, before `0.1.0`

**Why this file exists.** On 2026-12-10 the owner decided that the first version is released only when every
accepted decision record is implemented (ADR-0066, last amendment). This file orders that work. The journey of
ADR-0066 and its packaging stay in [v1-close.md](v1-close.md); this file starts where that one ends.

**Where each unit comes from.** Units marked *(review)* come from the acceptance review of 2026-12-10: the record's
section "Amendment: acceptance review (2026-12-10)" is the specification. Units marked *(0066 list)* come from the
list "What stays out" of ADR-0066 and from the index; their records were **not** audited against the code in that
review, so the first step of each is a read-only audit (what is built, what is stale), as was done for the others.

**Rules.** A later record prevails over an earlier one. UI units follow the project rules: the mockup is the
specification, and a unit marked **needs mockup** stops and asks the owner before any UI code. Nothing is built
that no record decides.

## Phase A — What is said is true (no mockup needed)

Small, independent units; each can go to one worker.

- [x] (2026-12-10; the reader does not draw `needs-review` yet, and "not current" for an older match version needs a field in the check record: both left, the first needs a mockup) A1 *(review)* Locators: the quote-match threshold is a named, versioned constant recorded with each validity result; a quote found more than once with no structural address is `inconclusive` (ADR-0006). The reader's re-anchoring answers "needs review" in the same case (ADR-0056).
- [x] (void, 2026-12-10: the unit rested on a wrong reading by the review. ADR-0063's amendment of 2026-11-04 replaced decision 11; the note's front matter is the reference and the code already writes it. Corrected in ADR-0056.) A2 An annotation's front matter is `reference:`.
- [x] (2026-12-10; the 16000-character limit is on the person's task text only; not observed live) A3 *(review)* The code session's task message carries the grounding brief and the project's brief (ADR-0026), with a test.
- [x] (2026-12-10; the reader already degraded, a test now injects the failure; the missing member is named in `members.liteparse: null`, not in `degraded`) A4 *(review)* `liteparse` is an optional member of the `lowfi` reader: a test loads the reader without the addon and gets a `degraded` answer; its licence is named in ADR-0069 (ADR-0032).
- [x] (2026-12-10; at 2,000 notes and 500 claims a turn with no change reads no file: 104–115 ms before, 15–19 ms after; a change that keeps size and time is seen only by `rebuildWorkspaceIndex`) A5 *(review)* The agent's workspace index is kept and updated from the change feed, not rebuilt each turn; a test holds the context card under its limit; acceptance check 3 of ADR-0014 is run at 2,000 items.
- [x] (2026-12-10: `liveCheck` on every coverage entry, kept with the run and sent by `discover.run`; Discover does not draw it, which needs a mockup; IEEE and Web of Science are not verified live) A6 *(review)* Discovery: the three acceptance examples of ADR-0008 are named tests; a connector with recorded-response tests only says "not verified live" in its coverage entry.
- [~] (2026-12-10: the list is made. Thirteen things are drawn only in `manuscript.html`: the comment composer with its kinds, @-mentions, the per-line "+", the note popover and margin markers, the Review filter, count and meta, the dock's Claim tab, the LTeX tooltip, the agent's ghost widget, the hint under the source, the live status line, and the behaviour of Suggesting and of Accept and Reject. 53 mockup pages link to it and 110 aria baselines name it. Not compared with `manuscript-comment.html`, which stays. The owner asked for a draft: `files-manuscript-review.html` (agent draft, 21 states) carries eleven of them; the composer and the @-mention list are already in `manuscript-comment.html`, in the old chrome. Waiting for the owner: the review of the draft, which of the two docks stays (Agent / Review / Claim with one list, or Build / Proposals / Comments / Agent), whether the agent's sentence is a ghost block or an inserted line, and whether the composer is redrawn in the Files chrome. `manuscript.html` is not removed until then.) A7 *(review)* `manuscript.html` is retired (owner, 2026-12-10): first list what it draws that `files-manuscript.html` lacks and ask the owner about each; then remove the page, its styles and its tests (ADR-0034).
- [x] (2026-12-10: `secrets.spec.ts`, 4 of 4 in both themes; 31 specs tagged `@real`, listed and not run in this unit. No spec runs a real kernel: see A11.) A8 *(review)* UI tests: a test that no key reaches a trace or a screenshot; the suite tagged as real (compiler, kernel, package) is named and listed in ADR-0015.
- [x] (2026-12-24: eight states of the page compared with the mockup in both themes, pictures looked at; a network of terms was added to the mockup's states so that a drawing is compared) A9 *(0066 list)* ADR-0031: structural parity and screenshots of Bibliometrics, which its Implementation line says are pending.
- [x] (2026-12-24: `notebook-real.spec.ts`, 7 tests: run, variables, error, interrupt, restart, a kept figure, table and HTML, long output, a script in Analysis. They need a Python with ipykernel, named by `KINQUIRIA_PYTHON`.) A11 A spec with a real Python kernel in the suite tagged `@real`: every notebook spec uses a fake kernel today (found by A8; ADR-0015).
- [x] (2026-12-23; `library-enrichment.html` is an agent draft, not reviewed by the owner) A10 *(review)* Entries say "not enriched" until enrichment has run for them (ADR-0010).

## Phase B — The ledger on the screen

Much of the rest shows claims, checks and evidence, so this comes before C, D and E.

- [~] (2026-12-23: the Ledger page and the server methods that read the ledgers are built, read only; the reader's tabs and the other docks' Review and Claim tabs are not) B1 *(0066 list)* Ledger page; claims, checks and evidence in the interface (ADR-0056 d.9; the reader's Claim, Checks and Evidence tabs; the Review and Claim tabs of the dock). Server methods that read a ledger first.
- [x] (2026-12-24) B2 *(review; owner)* "Use as evidence", "Extract table…" (a CSV and its record) and "Extract equation…" (LaTeX; a note on an equation has it) in the reader (ADR-0004, amendment of 2026-12-24). Left: several lines and matrices by rules, a trial with a real model.
- [ ] B3 *(owner, 2026-12-24)* **Data from a chart.** From a figure marked in a PDF (or any image of the project), rebuild the data its authors plotted, by hand and with help from a model, as one CSV per image, for notebooks, scripts and the manuscript. ADR-0004 names chart digitization and what must be kept (calibration, linear and log scales, series, uncertainty, "estimated"), and `experiments/m3` did it once with a script; no record describes the tool. Needs its own ADR (0082) and mockup: kinds of chart (lines, points, bars, error bars, histogram, box, heat map, polar, ternary), linear, log, date and category axes, several series, turned or skewed scans. Starts from the figure's bar of the reader (B2). **First unit built 2026-12-24 (ADR-0082):** points, lines and bars; linear, logarithmic, date and category axes; by hand or found by colour; one CSV with uncertainties; opened from a figure of the reader or an image. The agent's reading and the places of a chart that is drawn in the PDF are built too. So is the table in the manuscript, with its source cited. Left: a claim marked as resting on estimated data, one value of a chart in the text, and other kinds of chart. Choosing one of several charts of a figure is built. The tools to draw, tighten, fit and measure (owner, 2026-12-25; amendment of ADR-0082) are built, and tried on lines whose values are known. Left of them: scans, and people instead of a simulated hand.
- [x] (2026-12-24: built with J16, seen again in the review of this date: the chips are in the text of the note, and Backlinks counts claims beside notes and maps) B3 *(review)* Links from claims to notes: claim chips in a note, and claims counted in Backlinks (ADR-0033).
- [x] (2026-12-24: maps, notes and claims were refused already; a manuscript that names the note is one more use, and its row opens the file) B4 *(review)* Deleting an annotation that a manuscript, a map or a claim uses is refused with the list of uses (ADR-0056).

## Phase C — What the agent proposes is a record a person decides

- [x] (2026-12-24) C1 *(review)* A proposal item in the agent protocol; the session's card with Accept and Reject; a rejected proposal is kept (ADR-0035, ADR-0014 d.5). Removes four parity entries.
- [x] (2026-12-24) C2 *(review)* The confirmation shows the diff, bound to the revision it was made from; a moved file is asked again; a long diff says what it leaves out (ADR-0046).
- [x] (2026-12-24) C3 *(review)* The agent's proposals on a map, and for an agent cell the session and run that wrote it (ADR-0033).
- [x] C9 *(built 2026-12-24: ADR-0084, decisions 1 to 8; the choices of decision 7 are in the record)* **A result of the person's own as evidence of a claim.** `ledger.html` draws it ("Your result: life ratio") and the ledger can hold it (an evidence link to an `artifact`), but nothing in the application writes one: `ledger.claim.save` and `ledger.claim.evidence` take only a passage of a reference. It takes a kept output, value or table by its `R-` reference, at the revision it had. With it, the end of ADR-0082 decision 10: a claim whose evidence is read from a chart is marked as resting on estimated data, in its row and beside the evidence. Part of M1b: a result has to reach the claim it supports.
- [ ] C4 *(review)* Mentions resolved on the server to `{id, revision}` (ADR-0014 d.2). **Needs mockup** of the composer's picker.
- [~] (2026-12-24: the trace is built; the conversation links in Backlinks are not) C5 *(review)* The trace tells what was read from what the answer cites (ADR-0014). Conversation links counted in Backlinks (ADR-0033).
- [~] (2026-12-24: the words and the suggested tag are built; the spike on `p1` is not run) C6 *(review)* Grounded answers: "located", never "supports", wherever a citation is shown; the agent's suggested tag drawn as a suggestion (ADR-0029). Then the acceptance spike on `p1`, written into the record.
- [ ] C7 *(0066 list)* Decision probes; the vocabulary agent; external agents over ACP wired to the interface (ADR-0045). **Needs mockup** for ACP.
- [x] (2026-12-24; "Settings › Models" and "About this session") C8 *(0066 list)* Agent memory: the person lists, edits and deletes it, and sees when it is unavailable (ADR-0024 d.5, d.6). **Needs mockup.**

## Phase D — Notes

- [x] (2026-12-24: it was built with ADR-0075, `notes.spec.ts`, `parity notes*`; now the graph says that its groups can change) D1 *(review)* The Notes page with table and graph (`notes.html`); "All notes" stops being unavailable (ADR-0030 d.11).
- [x] (2026-12-24: `notes-tags.spec.ts`; ADR-0030, *Implementation* of that date) D2 *(review)* Tags by id: only an exact match with an accepted term is bound; the rest stay free tags, listed for the person; the proposed state of a tag; promotion through the review queue (ADR-0030 d.2 to d.9, as changed by ADR-0038 and ADR-0040).
- [~] (2026-12-24: public notes, and the renderers of `source-passage`, `figure`, `table`, `note` and `answer`, in LaTeX and Markdown. Left: `cell`, `file`, `link` and a passage of a project file, whose rendering no record decides) D3 *(0066 list)* Reference type renderers and public notes (ADR-0063 steps 3 and 4).
- [x] (2026-12-24: they were built; a rename changes the title and never the file or the id, so no map node is rewritten: ADR-0063, amendment of that date) D4 Rename and delete of a note. **Needs mockup** and a decision (a rename rewrites map nodes); listed open in `v1-close.md`, L7.

## Phase E — The manuscript reviewed

- [x] (2026-12-24: one anchor for comments and suggestions, in no mark of the .tex; ADR-0034, amendment of that date) E1 *(review)* The sidecar that anchors a comment or a proposal to source text: design first, in ADR-0034, before any code.
- [x] (2026-12-24: `manuscript-review.spec.ts`; not built: a private note on the text, *Only me*, which is J11) E2 *(review)* Comments (reply, resolve, re-anchor) and Suggesting as a real mode (ADR-0034), as `files-manuscript.html` draws them. **Needs mockup** if that page lacks them (see A7).
- [x] (2026-12-24: the check runs on every suggestion of the agent; a blocked one is counted and can be seen. The voice of the writer is J2, not built) E3 *(review)* Style proposals from the writer with the invariant check (cites, labels, values, math, every `\kq…` macro) before a proposal is shown; the card says what was checked; blocked proposals counted (ADR-0022 layer 2).
- [x] (2026-12-24: a paragraph is suggested in English beside the person's own, which stays with the accepted one and can be shown again; "Correct the language" checks a draft; `manuscript-review.spec.ts`. The pair is of paragraphs, as the record decides, not of two whole files. The switch in Settings › Writing (ADR-0022 d.6), the version of the instructions (d.7) and numbers read by language are built too. Not built: the measurement (d.9)) E4 *(review)* The language pair (ADR-0022 layer 3).
- [ ] E5 *(0066 list)* SyncTeX and the PDF preview pane; what ADR-0068 lists as waiting (types `note`, `cell`, `answer`, `file`, `link`; SVG; number formats).
- [x] (2026-12-24: *Check before submitting…*, `submission-check.html`, `submission.spec.ts`. No rules of a journal and no checklist are shipped: the person writes them or loads a file. Not built: a style given as a CSL file (it is compared by its LaTeX name), and the measurement of misses and false alarms (ADR-0023 d.10), which the page says) E6 *(review)* Pre-submission readiness (ADR-0023): journal requirements as data, guideline items with quotes, recomputed numbers ("not checked" for what cannot be read), reference integrity with the date of the retraction check, the AI-use statement as a draft the author confirms. After G4. **Needs mockup.**

- [~] (2026-12-23: the manuscript builds after a pause, with its switch in Settings (`files-manuscript.html`)) (mockup drafted 2026-12-10: `files-manuscript-autobuild.html`, not reviewed by the owner; no code) E7 (ADR-0071, the owner's request of 2026-12-10) The manuscript builds by itself: agent-draft mockup of the switch and its states first, then the state machine in the viewer with a fake-clock test.
- [ ] (measured 2026-12-10, `experiments/pdf-dark/report.md`; mockup drafted, `reader-dark-pages.html`, not reviewed by the owner; real papers not measured; no code) E8 (ADR-0071) PDF pages follow the theme: the measurement of `pageColors` against included figures first, then the mockup draft of the control and a dark page, then the one page component.

## Phase F — The notebook

- [x] F1 *(review)* The files a run read and wrote, recorded with the run (ADR-0043). First of this phase. Done 2026-12-18: an audit hook in the kernel records Python `open`s inside the project (path, role, size, time), stored in `metadata.kinquiria.run.files`; limits: files opened by subprocesses or native code are not seen (the record and the group's title say so), the list is cut at 100, a cancelled run keeps none; `notebook-run-files.html` is an agent draft, not reviewed by the owner.
- [~] (2026-12-23: scripts run beside notebooks, with their runs (ADR-0073); *Run as a job*, the list of jobs and wall, CPU and memory are left) F2 *(review)* The Jobs lane; wall, CPU and peak memory of a run (ADR-0043, ADR-0053 d.4).
- [~] (2026-12-23: the limits are settings and are read, and the agent asks before it edits or runs, with a remembered choice; Shift+Tab, the system clipboard and the persistent kernel are left) F3 *(0066 list)* Kernel limits as settings (ADR-0053); the Shift+Tab inspector and the system clipboard (ADR-0064); the agent's confirmation with a remembered choice where it is not built (ADR-0052); the persistent kernel P2 (ADR-0042).

## Phase G — The literature

- [ ] G1 *(review)* Measurement (ADR-0021): three published reviews chosen and frozen; recall with precision; extraction accuracy. First, because G5 and G6 show figures that come from it. **Recall of searches written by hand done 2026-12-25** (`experiments/discover-recall`): OpenAlex now looks in title and abstract. Left: searches made by the agent, extraction accuracy, cost. Semantic Scholar is asked in the order of citations (6 of 500 useful became 36).
- [~] (2026-12-23: a reference or a whole library is enriched by DOI, on the person's request, with database, date and fields recorded and a person's edit never replaced. 2026-12-24: entries without a DOI, by their PubMed or OpenAlex identifier, and by title as a proposal the person confirms; citation counts. Left: ORCID, affiliations and references; running by itself on every new entry; the live check of Unpaywall and Europe PMC) G2 *(review)* Enrichment on every entry, recording database, date and fields, never over a person's edit (ADR-0010 d.2); the live check of Unpaywall and Europe PMC, dated.
- [ ] G3 *(review)* Precision of model-proposed keyword variants on a labelled sample of the owner's library (ADR-0011); the cited-keyword half of ADR-0038 d.5 and ADR-0039 d.6 *(0066 list)*.
- [~] (2026-12-24: the retraction check the person starts, "last checked", the report in *For you* with what rests on the reference, the mark, and saved searches looked at every week. Left: corrections and expressions of concern, records whose details changed, the mark on the cards of a map and in the answers of the agent, a live answer of Crossref with a retraction; a schedule for the check is not decided) G4 *(review)* Watching the literature and retractions (ADR-0020): "retraction last checked" per source, re-run of saved searches as a diff, proposals with the claims and passages that rest on the source. **Needs mockup.**
- [ ] G5 *(review)* Systematic review (ADR-0019): Discover's judgment extended to the one screening record; protocol, conflicts, extraction cells, the derived flow. **Needs mockup.**
- [ ] G6 *(review)* Open problems (ADR-0017): the spike on one real theme first; then the record kinds, the links, the view with confirmed links by default. The trial was done on 2026-12-25 (`experiments/open-problems/RESULT.md`). **Built 2026-12-25**: records and links in the ledger, proposals of the agent that wait until a person keeps them, the server, the page beside the claims (`problems.html`; not seen by the owner). Left: the relation `opens`, the filter by theme in the page, the check that a link says what it claims, the case family, a real run on the demonstration library.
- [~] (2026-12-23: provider plugins are built, in Settings; document processors are left) G7 *(review)* Document processors as plugins (ADR-0032): manifest, routing as data with its measurement, what is dropped counted; provider plugins (ADR-0013 d.27) *(0066 list)*.
- [~] (2026-12-23: publisher profiles are built and listed in Settings; bibliometric charts partly; the rest is left) G8 *(0066 list)* Publisher profiles (ADR-0070); what ADR-0047 takes as direction; bibliometric charts; subscription sign-in; access control of named libraries (ADR-0009).

## Phase H — The shell and the files

- [x] (2026-12-23: built, with SVG charts of our own instead of ECharts, by the amendment of ADR-0072) H0 (ADR-0072, the owner's decisions of 2026-12-10; **not to start until the owner has reviewed the proposal**; one delivery) The CSV viewer: agent-draft mockup of the Chart mode, our own grid, rows by range on the server, the chart component on ECharts, the old library removed. Replaces the CSV part of U4.
- [~] (2026-12-24: U4, U6, U7, U9, U10, A1, A3, A4 built, and most of editor phases 2 to 4. Left: writing in the Markdown page (U5, needs a library and the owner's choice), proposals of the agent for data files (A2), and the rest listed in `editor-vscode-grade.md`) H1 *(0066 list)* Files units U4, U5, U7, U9, U10 and A1 to A4 (ADR-0060); editor phases 2 to 4 (`editor-vscode-grade.md`).
- [~] (2026-12-23: *For you*, messages, commands (Ctrl+K) and the context menus of the rebuilt pages are built; auto-update and the desktop menus are left) H2 *(0066 list)* Notifications centre (ADR-0013 d.16), command palette, native context menus, auto-update; ADR-0013 d.22 to d.28, not audited.
- [x] (2026-12-24: *Settings › About the project*, `settings-project.html`: title, description, rules for the agent, what each library is for, field, languages and citation style; a text changed by hand meanwhile is not written over. The places of new things and the order of the sources are still edited in the file) H3 *(0066 list)* The editing surface of the project descriptor (ADR-0025).
- [x] (2026-12-24) H4 Review while a folder import runs, when the server sends a row per file (ADR-0036).

## Phase J — What the feature audit found in no unit (2026-12-23)

The simplified interface ([ux-app.md](ux-app.md)) comes first: it gives each of these its place. Evidence, feature by feature, in
`docs/design/feature-audit/`. "Drawn" means that a mockup exists; the others need one first, drafted by the agent (owner, 2026-12-18).

- [~] (2026-12-23: the engine of the panel, the helpers inside the application, the one reviewer with its lenses and the analyst are built and tested with stand-ins; its page follows its mockup; left: `agent-review.html`, the form for the report of an invited person, a run with a real model, and what ADR-0077 only proposes) J1 The panel of reviewers (ADR-0079), the lenses of ADR-0078 and the analyst instead of the programming agent (ADR-0077). Drawn: `reviewer-panel.html`, `agent-review.html`, `settings-models.html`.
- [ ] J2 The voice of the writer (ADR-0080, **proposed**: the owner has not accepted it).
- [~] (2026-12-23: built for Files, scripts, notebooks (the file only) and the reference chosen in the Library: `agent.looking`, `packages/workbench-server/src/looking.ts`. Claims, the reader, notes and maps too: every page says what it has open. Left: the page and the passage of a PDF, the cell of a notebook, the card of a map. `GS_SESSION_KIND` goes with J1, since code sessions end) J3 The agent knows what is open and selected (`GS_UI_STATE`) in every viewer, and what kind of session it is (`GS_SESSION_KIND`): the tools read both and nothing sets them (ADR-0060 section 7, A1).
- [~] (2026-12-24: built for the manuscript: `manuscript_suggest`, from the Agent tab, the rows of *Ask the agent*, *Discuss*, *Suggest again* and an @agent in a comment. Left: the other files, and a new .tex) J4 The agent really proposes changes to a manuscript, and to the other files (ADR-0060 A2): the cards exist and only tests create proposals. With E2 and E3.
- [x] (2026-12-24: the notebook, the map, the card and *Used in* were built; now a table opens in a new notebook or script, and the answer to leave Files is remembered for each place and forgotten in Settings) J5 Going from one place to another: a notebook and a map in Files with *Open in…*, a CSV into a notebook, a passage from a map card, *Used in* of a reference (ADR-0060 U7, U10, A4; ADR-0013 d.9).
- [x] (2026-12-24: looking up DOIs during a folder import was built; now a conflict is decided in *Imports*, authors that may be one person wait in *People*, and retracted works are marked, with G4; the works a file of a folder import could be, and merging two references of a library, which can be split again) J6 Library: an import conflict decided on screen (ADR-0005); look up DOIs during a folder import (ADR-0013 d.19); proposed merges of authors (ADR-0011 d.5); retracted works marked (ADR-0010; with G4).
- [x] (2026-12-24: filtering by theme and the notes of a term were built; now a vocabulary is imported from a SKOS file or a table, the references are filtered by a preferred term, the vocabulary map is saved as a map, and Coverage has its two rows. The works cited and missing come from the last *Works linked to yours*: before one, the row is not drawn) J7 Vocabulary: importing a controlled one (ADR-0011 d.1); filtering the library by a term or theme (ADR-0038 d.4); a term lists its notes (ADR-0030 d.8); the map saved as one the person edits (ADR-0040 d.6); two rows of Coverage.
- [x] (2026-12-24: colour by mean year or by citations and density were built; now groups are found with a recorded seed, among all the items and not only the drawn ones, and the terms of titles and abstracts make a network. `networkanalysis-ts` is not a dependency: Louvain groups and the layout are our own, deterministic) J8 Bibliometrics: overlay by year or citations, density, clusters with a recorded seed, terms of titles and abstracts (ADR-0013 d.9).
- [~] (2026-12-24: publish to a library, take back, and copy from another project: `notes-sharing.spec.ts`. Left: import from the agent's memory) J9 Notes: import from the agent's memory, publish to a library, copy from another project (ADR-0063 amendments; ADR-0024).
- [x] (2026-12-24; the 3D and HDF5 viewers are not decided and not built) J10 Files: open to the side, compare, replace in files, Markdown as a page, encoding and line ending, viewers for 3D and HDF5 (ADR-0060; the last are "proposed, not decided").
- [ ] J11 Manuscript: rename a label everywhere, compare versions, private notes, export to DOCX, one `.tex` for the journal (ADR-0013 d.5 to d.8, ADR-0068).
- [x] (2026-12-24: JupyterLab from *More*, R environments and notebooks, HTML outputs in a closed frame; long outputs were built. Left: a run with a real JupyterLab, a real R and a real Julia, none of which is on the computer where it was built; making a Julia environment, since IJulia is not on conda-forge; Keep and a note on an interactive page, which ADR-0062 d.7 does not cover.) J12 Notebook: open in JupyterLab, R and Julia, HTML outputs in a sandbox, long outputs that scroll (ADR-0013 d.10, ADR-0064 d.4).
- [x] (2026-12-24: the mirror for packages is built; the others are removed, with an amendment in ADR-0013, 0053, 0061 and 0066, and each returns with what it governs) J13 Settings that are saved and read by nobody: `packages.*`, `notebook.jobDeadlineSeconds` and `jobGraceSeconds`, `tools.texEngine`, `notifications.onlyMine`, `notifications.background_started.*`. Build what reads each, or remove it by a record.
- [x] (2026-12-24: the month by kind of work, counted from this version on; the disk the application takes, and cleaning its downloads. The person's own pixi keeps its downloads and is not cleaned) J14 Usage and cost by kind of work (`settings-models.html`), and disk space (`settings-about.html`).
- [ ] J15 The whole application in Spanish: server errors, reasons of migrations, relative times, names of the manuscript languages (ADR-0076).
- [x] J16 Claims: add evidence from a passage or a note, comment on a claim and answer or close the comment (ADR-0056). Without the first, a claim that a person writes stays a draft for ever.
- [x] (2026-12-24) J17 Agent: attach a file, what it remembers (ADR-0024), where each statement comes from (ADR-0035), *Next time* for every kind of permission (ADR-0052). The details of a helper's work reach the page in English.

## Phase I — Platforms and release

- [ ] I1 *(0066 list)* Windows and macOS.
- [ ] I2 The open items of `v1-close.md`: T2.3 (deb), T2.4, T2.5, T5.2, then T6.4 (README, CHANGELOG, tag).

## Phase K — Last (owner, 2026-12-24)

- [ ] K1 An MCP server, so that an agent outside (Claude, Codex, OpenCode) works with a project or brings its own (ADR-0083, **proposed**). It shares its tools and its page in Settings with ADR-0045 (C7). Mockup first.

## Phase L — What is still only proposed (owner, 2026-12-24; after the accepted records are built)

- [ ] L1 Read every record, and every decision inside an accepted one, that was not built because it is only proposed: ADR-0080, ADR-0083, the decisions of ADR-0077 beyond 1 and 6, the viewers for 3D and HDF5 of ADR-0060, and whatever else says so. For each one: can it be built, and what does it give a researcher. The answer is written in the record.
- [ ] L2 Build those worth it, revised where they need it. One that is not worth it is rejected with its reason, and not left as proposed.
- [ ] L3 *(owner, 2026-12-24)* Integration with Lean (ADR-0085, **proposed**): a derivation of the manuscript or a claim tied to a theorem that Lean checks. The trial is done with problems of Lean's site and one applied derivation (`experiments/lean-trial`): it works, 11 GB. Mockups before building.
- L4 *(owner, 2026-12-25: "leave it written and thought out"; not for the first version, so not a unit to do)* An analysis on another computer (ADR-0087, **proposed**): by SSH, then Slurm, then Google Colab, then a kernel there; with or without the agent. `packages/compute` has the contract and a simulated backend. Mockups before building; then a computer of the owner's to try it on.

## Phase M — The whole application against good research practice (owner, 2026-12-24; after phase L)

- [ ] M1 A review of the whole application as what a researcher needs for research of quality: the literature, the question and the plan, the analysis of data, the results, the writing and the submission. Set against known methods and guides and against what respected researchers have written about how they work, each with its source.
- [ ] M1b In the same review, how the parts of the application are joined (owner, 2026-12-24): each small piece of an investigation has its own place in it. For every piece (a source, a passage, a note, a search, a value, a claim, a run, a figure, a table, the data behind a chart, an equation, a map, a conversation, a decision of a reviewer): where it is made, where a researcher needs it next, whether it gets there without being copied by hand, whether it says where it came from, and whether what uses it knows when it changes. A map of what is joined and what is not, with the manuscript first: what can go into each part of a paper (introduction, methods, results, discussion, references, supplementary material), and from where.
- [ ] M2 From it, a proposal: improvements, tools and ways of working, in order of what they give. **The owner sees it before it is built.** Out of scope: direct connections with laboratory instruments.

## Phase N — What the open issues on GitHub still ask (read against the code on 2026-12-24)

Each issue was read criterion by criterion against the code and its tests, without running anything. Check a line again
before building it. #196, #197 and #223 to #227 were closed that day with their evidence.

- [ ] N1 Notifications and tasks (#205, #206): records of tasks and notices kept by the server; a test that a notice does not move the focus; menus of the system, or a record that says they are not wanted.
- [ ] N2 Files and Start (#193, #194, #195): image and CSV of a plot made from a table, with its values as a table; renaming a project; the six ways of working; accessibility of the text and Markdown tabs.
- [ ] N3 Reader (#198): the same highlight twice is one note; "Copy with locator".
- [ ] N4 Vocabulary and charts (#199, #200, #201, #202, #181): the words a search will use for a selected group; a limit of size and a notice of an old map; a chart with no data says why; tests that count again; accessibility of these pages.
- [ ] N5 Claims (#203): the person's confirmation as part of the request when a claim is accepted or retracted; a test that the agent cannot accept.
- [ ] N6 Copying a reference to another library (#209): the server has it, no control calls it.
- [ ] N7 Command palette, panels and letters (#208, #219, #222): sources that could not be searched; a question for the agent from the palette; nothing lost when a panel is hidden; the letter type as a setting.
- [ ] N8 Environments and notebooks (#204, #212): the agent proposes a package and the person approves it; what isolates a run asked for by the agent; the window "How to fix it" says what to do on Ubuntu 24.04, where bubblewrap is installed and forbidden (mockup first).
- [ ] N9 Map proposals (#211) and the letter to the editor with the answer to reviewers (#239).
- [ ] N10 Memory and size of the installer measured (#213, with I2); styles defined twice (#214); the fidelity list closed row by row (#216).
- [ ] N12 *(found 2026-12-24 with a real paper)* **The text of a PDF whose font of signs names them wrongly.** In papers set as those of PLOS until about 2015, the minus is written as a "2", the plus-minus as a "6" and the less-than as a comma. `packages/harness/src/pdf-sign.ts` tells them apart by their outline, and the tables and equations use it. The text that is copied, quoted, searched and given to the agent does not: "a slope of −0.37" is still "a slope of 2 0.37". The reader, the anchors of the notes, the check of a passage and the index have to change at once, and a quote taken before has to be found still.
- [ ] N13 *(found 2026-12-24)* "Extract table…", "Extract equation…" and "Extract data…" are under "…" in the bar of a marked area, where few will look. Put them first for what the area is.
- [ ] N14 *(found 2026-12-24, writing a whole small investigation from an empty home)*:
  - "+" in Files has no "New manuscript": a paper begins as an empty file (mockup first).
  - A reference that came from Discover says "Not enriched. Only what the file says is known", which is not so, and references are completed one by one.
  - A quote keeps the hyphen or the space of the end of a line ("accord- ing", "3/ 4"), and its check then says "inconclusive" (with N12).
  - A citation put after a word has no space or tie before `\cite`.
  - The link of a result in the details of a claim goes to Files and not to the notebook.
  - The columns of the extracted table are narrow.
  - A note cannot be dragged from the side panel to a map.
- [ ] N11 To decide in phase L: #215, #235 (ADR-0083), #241 (ADR-0030 covers most of it), #175, #176, #177, #34 (ADR-0084), #244.

## Not decided here

- The order between phases C to H after B is a proposal; the owner may change it.
- The human gates (#58, #60, M0b, M3) stay as ADR-0066 section 4 left them: they do not block the release.
- Units marked **needs mockup** wait for the owner's pages; ADR-0066's freeze on new mockup pages is lifted for them by its amendment of 2026-12-10.

## Log

- 2026-12-10: file written after the acceptance review (96f5583).
- 2026-12-10: phase A started with workers. A1, A3, A4, A5, A8 done; A2 void (a wrong reading by the review, corrected in ADR-0056); A7 listed and waiting for the owner; A6 in hand. After them: core 178, library 672, ledger 184, harness 864, server 989 (10 skipped), app 730, no failure. The harness test command did not run `dist/delegation/*.test.js`; it does now.
- 2026-12-23: the three worktrees left uncommitted on 2026-12-18 (`-w1`, `-w2`, `-w3`) were finished and merged: F1, A10, and B1 and G2 in part. Found on the way and fixed: reading a ledger verified the whole journal twice per claim (5.1 s for 24 claims, 0.9 s now, the same answer); a project's first ledger did not reach an open page; a draft whose locator check passed said "no check yet"; the server wrote to an event stream it had closed. Unit tests on `main` pass except the known `keyword-group.html` mark. Clue on the empty files with binary names: two appeared at 08:42:10, 0.14 s apart, during the full `workbench-server` test run. Left for the owner: the worktrees `-layout` (superseded by phase L), `-csv` (an earlier mockup) and `-electron` (its `electron-real.spec.ts`, a real-window spec, is not in `main`).
- 2026-12-23: the owner asked for a simpler interface before the rest. Every record and mockup was read again (`docs/design/feature-audit/`), the mockups were redrawn, ADR-0073 to ADR-0081 were written, and the application follows them on `work/ux-simplify` (`ux-app.md`). F2, F3, G7, G8, E7, H0 and H2 were out of date here and are corrected; phase J lists what was in no unit.
- 2026-12-24: J5, J7, B3 and B4 on `work/links`: an audit first (B3 and half of the others were built), then what was missing. The review queue holds the pairs of one library, the destination of the project; suggestions about words made in another library are not seen there.
- 2026-12-24: C1, C2, C3, C8 and J17 built, and C5 and C6 in part, on `work/agent-trust`. The parity rows that said "not built" for them are gone. Still open from these records: mentions resolved on the server (C4), the mark on an answer that names an item it never read (ADR-0014), the agent's suggested tag on a note in Details (ADR-0030), and the questions of the record-writing tools, which are still in English.

- 2026-12-24: the repository on GitHub brought up to date: front page and guides for researchers, the development container removed, security updates (63 alerts), both checks corrected, and the open issues read against the code (phase N).

## Reader overhaul (2026-12-24)

- [x] The reader is quick, has its contents beside the pages, and treats figures, tables and equations apart from text (ADR-0056, amendment of 2026-12-24).
- [x] Every change of the data made the next read wait until the whole project was prepared again (up to 8 s and more on a loaded computer; a title typed during a folder import took 18 s). A project is prepared when it opens; after a change a view reads again only what it shows.
