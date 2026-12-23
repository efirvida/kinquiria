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
- [ ] A9 *(0066 list)* ADR-0031: structural parity and screenshots of Bibliometrics, which its Implementation line says are pending.
- [ ] A11 A spec with a real Python kernel in the suite tagged `@real`: every notebook spec uses a fake kernel today (found by A8; ADR-0015).
- [x] (2026-12-23; `library-enrichment.html` is an agent draft, not reviewed by the owner) A10 *(review)* Entries say "not enriched" until enrichment has run for them (ADR-0010).

## Phase B — The ledger on the screen

Much of the rest shows claims, checks and evidence, so this comes before C, D and E.

- [~] (2026-12-23: the Ledger page and the server methods that read the ledgers are built, read only; the reader's tabs and the other docks' Review and Claim tabs are not) B1 *(0066 list)* Ledger page; claims, checks and evidence in the interface (ADR-0056 d.9; the reader's Claim, Checks and Evidence tabs; the Review and Claim tabs of the dock). Server methods that read a ledger first.
- [ ] B2 *(review)* "Use as evidence" and "Extract table" in the reader, drawn unavailable today (ADR-0056 d.9).
- [ ] B3 *(review)* Links from claims to notes: claim chips in a note, and claims counted in Backlinks (ADR-0033).
- [ ] B4 *(review)* Deleting an annotation that a manuscript, a map or a claim uses is refused with the list of uses (ADR-0056).

## Phase C — What the agent proposes is a record a person decides

- [ ] C1 *(review)* A proposal item in the agent protocol; the session's card with Accept and Reject; a rejected proposal is kept (ADR-0035, ADR-0014 d.5). Removes four parity entries.
- [ ] C2 *(review)* The confirmation shows the diff, bound to the revision it was made from; a moved file is asked again; a long diff says what it leaves out (ADR-0046).
- [ ] C3 *(review)* The agent's proposals on a map, and for an agent cell the session and run that wrote it (ADR-0033).
- [ ] C4 *(review)* Mentions resolved on the server to `{id, revision}` (ADR-0014 d.2). **Needs mockup** of the composer's picker.
- [ ] C5 *(review)* The trace tells what was read from what the answer cites (ADR-0014). Conversation links counted in Backlinks (ADR-0033).
- [ ] C6 *(review)* Grounded answers: "located", never "supports", wherever a citation is shown; the agent's suggested tag drawn as a suggestion (ADR-0029). Then the acceptance spike on `p1`, written into the record.
- [ ] C7 *(0066 list)* Decision probes; the vocabulary agent; external agents over ACP wired to the interface (ADR-0045). **Needs mockup** for ACP.
- [ ] C8 *(0066 list)* Agent memory: the person lists, edits and deletes it, and sees when it is unavailable (ADR-0024 d.5, d.6). **Needs mockup.**

## Phase D — Notes

- [ ] D1 *(review)* The Notes page with table and graph (`notes.html`); "All notes" stops being unavailable (ADR-0030 d.11).
- [ ] D2 *(review)* Tags by id: only an exact match with an accepted term is bound; the rest stay free tags, listed for the person; the proposed state of a tag; promotion through the review queue (ADR-0030 d.2 to d.9, as changed by ADR-0038 and ADR-0040).
- [ ] D3 *(0066 list)* Reference type renderers and public notes (ADR-0063 steps 3 and 4).
- [ ] D4 Rename and delete of a note. **Needs mockup** and a decision (a rename rewrites map nodes); listed open in `v1-close.md`, L7.

## Phase E — The manuscript reviewed

- [ ] E1 *(review)* The sidecar that anchors a comment or a proposal to source text: design first, in ADR-0034, before any code.
- [ ] E2 *(review)* Comments (reply, resolve, re-anchor) and Suggesting as a real mode (ADR-0034), as `files-manuscript.html` draws them. **Needs mockup** if that page lacks them (see A7).
- [ ] E3 *(review)* Style proposals from the writer with the invariant check (cites, labels, values, math, every `\kq…` macro) before a proposal is shown; the card says what was checked; blocked proposals counted (ADR-0022 layer 2).
- [ ] E4 *(review)* The language pair (ADR-0022 layer 3).
- [ ] E5 *(0066 list)* SyncTeX and the PDF preview pane; what ADR-0068 lists as waiting (types `note`, `cell`, `answer`, `file`, `link`; SVG; number formats).
- [ ] E6 *(review)* Pre-submission readiness (ADR-0023): journal requirements as data, guideline items with quotes, recomputed numbers ("not checked" for what cannot be read), reference integrity with the date of the retraction check, the AI-use statement as a draft the author confirms. After G4. **Needs mockup.**

- [ ] (mockup drafted 2026-12-10: `files-manuscript-autobuild.html`, not reviewed by the owner; no code) E7 (ADR-0071, the owner's request of 2026-12-10) The manuscript builds by itself: agent-draft mockup of the switch and its states first, then the state machine in the viewer with a fake-clock test.
- [ ] (measured 2026-12-10, `experiments/pdf-dark/report.md`; mockup drafted, `reader-dark-pages.html`, not reviewed by the owner; real papers not measured; no code) E8 (ADR-0071) PDF pages follow the theme: the measurement of `pageColors` against included figures first, then the mockup draft of the control and a dark page, then the one page component.

## Phase F — The notebook

- [x] F1 *(review)* The files a run read and wrote, recorded with the run (ADR-0043). First of this phase. Done 2026-12-18: an audit hook in the kernel records Python `open`s inside the project (path, role, size, time), stored in `metadata.kinquiria.run.files`; limits: files opened by subprocesses or native code are not seen (the record and the group's title say so), the list is cut at 100, a cancelled run keeps none; `notebook-run-files.html` is an agent draft, not reviewed by the owner.
- [ ] F2 *(review)* The Jobs lane; wall, CPU and peak memory of a run (ADR-0043, ADR-0053 d.4).
- [ ] F3 *(0066 list)* Kernel limits as settings (ADR-0053); the Shift+Tab inspector and the system clipboard (ADR-0064); the agent's confirmation with a remembered choice where it is not built (ADR-0052); the persistent kernel P2 (ADR-0042).

## Phase G — The literature

- [ ] G1 *(review)* Measurement (ADR-0021): three published reviews chosen and frozen; recall with precision; extraction accuracy. First, because G5 and G6 show figures that come from it.
- [~] (2026-12-23: a reference or a whole library is enriched by DOI, on the person's request, with database, date and fields recorded and a person's edit never replaced. Left: entries without a DOI, by their other identifiers and by title as a proposal; ORCID, affiliations and references; running by itself on every new entry; the live check of Unpaywall and Europe PMC) G2 *(review)* Enrichment on every entry, recording database, date and fields, never over a person's edit (ADR-0010 d.2); the live check of Unpaywall and Europe PMC, dated.
- [ ] G3 *(review)* Precision of model-proposed keyword variants on a labelled sample of the owner's library (ADR-0011); the cited-keyword half of ADR-0038 d.5 and ADR-0039 d.6 *(0066 list)*.
- [ ] G4 *(review)* Watching the literature and retractions (ADR-0020): "retraction last checked" per source, re-run of saved searches as a diff, proposals with the claims and passages that rest on the source. **Needs mockup.**
- [ ] G5 *(review)* Systematic review (ADR-0019): Discover's judgment extended to the one screening record; protocol, conflicts, extraction cells, the derived flow. **Needs mockup.**
- [ ] G6 *(review)* Open problems (ADR-0017): the spike on one real theme first; then the record kinds, the links, the view with confirmed links by default. **Needs mockup.**
- [ ] G7 *(review)* Document processors as plugins (ADR-0032): manifest, routing as data with its measurement, what is dropped counted; provider plugins (ADR-0013 d.27) *(0066 list)*.
- [ ] G8 *(0066 list)* Publisher profiles (ADR-0070); what ADR-0047 takes as direction; bibliometric charts; subscription sign-in; access control of named libraries (ADR-0009).

## Phase H — The shell and the files

- [ ] H0 (ADR-0072, the owner's decisions of 2026-12-10; **not to start until the owner has reviewed the proposal**; one delivery) The CSV viewer: agent-draft mockup of the Chart mode, our own grid, rows by range on the server, the chart component on ECharts, the old library removed. Replaces the CSV part of U4.
- [ ] H1 *(0066 list)* Files units U4, U5, U7, U9, U10 and A1 to A4 (ADR-0060); editor phases 2 to 4 (`editor-vscode-grade.md`).
- [ ] H2 *(0066 list)* Notifications centre (ADR-0013 d.16), command palette, native context menus, auto-update; ADR-0013 d.22 to d.28, not audited.
- [ ] H3 *(0066 list)* The editing surface of the project descriptor (ADR-0025). **Needs mockup.**
- [ ] H4 Review while a folder import runs, when the server sends a row per file (ADR-0036).

## Phase I — Platforms and release

- [ ] I1 *(0066 list)* Windows and macOS.
- [ ] I2 The open items of `v1-close.md`: T2.3 (deb), T2.4, T2.5, T5.2, then T6.4 (README, CHANGELOG, tag).

## Not decided here

- The order between phases C to H after B is a proposal; the owner may change it.
- The human gates (#58, #60, M0b, M3) stay as ADR-0066 section 4 left them: they do not block the release.
- Units marked **needs mockup** wait for the owner's pages; ADR-0066's freeze on new mockup pages is lifted for them by its amendment of 2026-12-10.

## Log

- 2026-12-10: file written after the acceptance review (96f5583).
- 2026-12-10: phase A started with workers. A1, A3, A4, A5, A8 done; A2 void (a wrong reading by the review, corrected in ADR-0056); A7 listed and waiting for the owner; A6 in hand. After them: core 178, library 672, ledger 184, harness 864, server 989 (10 skipped), app 730, no failure. The harness test command did not run `dist/delegation/*.test.js`; it does now.
- 2026-12-23: the three worktrees left uncommitted on 2026-12-18 (`-w1`, `-w2`, `-w3`) were finished and merged: F1, A10, and B1 and G2 in part. Found on the way and fixed: reading a ledger verified the whole journal twice per claim (5.1 s for 24 claims, 0.9 s now, the same answer); a project's first ledger did not reach an open page; a draft whose locator check passed said "no check yet"; the server wrote to an event stream it had closed. Unit tests on `main` pass except the known `keyword-group.html` mark. Clue on the empty files with binary names: two appeared at 08:42:10, 0.14 s apart, during the full `workbench-server` test run. Left for the owner: the worktrees `-layout` (superseded by phase L), `-csv` (an earlier mockup) and `-electron` (its `electron-real.spec.ts`, a real-window spec, is not in `main`).
