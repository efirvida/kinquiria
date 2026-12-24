# Group 6: ledger, checks, the agent, its proposals and its memory

Read in full: ADR 0001, 0002, 0003, 0004, 0006, 0012, 0014, 0016, 0017, 0024, 0026, 0033, 0034, 0035, 0045, 0046, 0052, 0059, 0066. Read in part: ADR-0013 (decisions 1-4, 6-8, 12-14, 16, 17, 20-28), 0029, 0056, `docs/design/identity.md`, ARCHITECTURE.md §12, §14, §20, §24 and Appendix B. Nothing was run: "built" means the code is there, not that it was seen working.

Paths: `R/` = `packages/workbench-app/src/renderer/`, `S/` = `packages/workbench-server/src/`, `H/` = `packages/harness/`, `M/` = `docs/design/mockups/`. "own view" in the last column is my judgement of frequency.

## 0. The questions asked, answered first

**Does a record fix the name "Ledger" on screen? No decision does.** The word is written in these places, all of which would follow a rename:
- `docs/design/identity.md:164` (activity bar list). It is the design guide, not an ADR, but it is the only text that states the label as a rule.
- ADR-0056 note 2026-12-23 (lines 139-146) calls it "the Ledger page" and says `ledger.html` is the page. It describes; it does not decide a name.
- ADR-0066 line 34 and `all-records.md:36` say "Ledger page". README.md:81 too.
- The mockup and the app: `M/ledger.html`, `R/ui/ActivityBar.tsx:35`, `R/views/ledger/LedgerShell.tsx:26,120`, `LedgerSidePanel.tsx` ("Ledger" title), and copy such as "nothing is added to the ledger" (`R/views/agent/NoteFromAnswer.tsx:198`, `R/views/notebook/NoteDialog.tsx:195`, `ReferenceDialog.tsx:102`, `Outputs.tsx:303`), "Reading the library and the ledger" (`R/views/settings/Latex.tsx:478`), "Always on protect the ledger" (`M/settings.html:265`).
- A second name is already in use: `M/startup-migrate.html:243` calls the same thing **"Research record"**.

What the records do fix is internal: "the ledger is the only epistemic authority" (ADR-0016:24), and ARCHITECTURE.md Appendix B defines Ledger. The rename needs the owner to change the mockups (CLAUDE.md rule 1), no ADR. One caution: "Claims" is exact for what the page lists today, but ADR-0017 puts **open problems** in the ledger, ADR-0019 puts screening records there, and `ledger.html` has a Kind filter with Sources, Runs and Artifacts. If those join the page, "Claims" becomes one tab of it. "Claims" fits if problems get their own place (Library, by theme), which ADR-0017 allows because it names no place.

**What must a person learn? The vocabulary that is only internal and need not appear:** posture, scout, worker, verifier, critic, judge, panel (as a noun), gentle-pi, orchestrator, transaction, journal, drift, promotion/staging, locator, selector, revision hash, exposure, context card, grounding pack, ACP, Engram, epistemic. ADR-0013 d.17 forbids the agent names outright. **What must appear:** the claim, its evidence, the four checks with their four outcomes, the scope, "proposal/accept/reject", and who decided.

**One common place for what waits for a person:** the records already decide it. ADR-0013 d.16 (line 405): "*Needs you* (a confirmation, a proposal waiting, a key to enter) stays in a notification center until it is handled, and raises a badge." It is not built (no bell in `R/ui/TitleBar.tsx`; unit H2 of all-records). Section 5.2 lists the 26 places it would gather.

## 1. Features in force that reach the screen

### A. Claims and checks

| # | ADR | What the person can do or see | State | Where the records put it | Mockup | Need |
|---|---|---|---|---|---|---|
| 1 | 0001; 0056 note | List the project's claims: statement, scope, evidence for and against, last check, draft or promoted | **built** `R/views/ledger/ClaimsTable.tsx` | Ledger page | ledger.html | weekly |
| 2 | 0001 | Counts per check dimension, never one overall score | **built** `R/views/ledger/LedgerSummary.tsx` | Ledger page | ledger.html | audit |
| 3 | 0056 note | Filter by check state, scope, open findings, needs a person; saved views | **partly**: saving a view and two of six views unavailable (`ledger-model.ts:20-23`, `LedgerSidePanel.tsx`) | Ledger side panel | ledger.html | weekly |
| 4 | 0001 am. 1 | Read a claim's statement and its declared scope | **built** `R/views/ledger/ClaimPanel.tsx` | Claim dock tab | ledger.html | weekly |
| 5 | 0001 am. 1 | Write a claim by hand, or declare or change its scope before judging | **not built**: no write method in `S/ledger-methods.ts`; ARCHITECTURE §12.4 (a) requires it with no model | no place decided | none | weekly |
| 6 | 0001, 0006 | See the evidence behind a claim: source, page, quote, supports / refutes / mentions | **partly**: `ledger.claim` sends it (`S/ledger-methods.ts`, `evidence`), nothing draws it; `ClaimPanel.tsx` shows only the number of links | Claim tab of the reader; **missing from ledger.html's own Claim tab** | reader.html:510 | weekly |
| 7 | 0001 | See each check: outcome, reason, limits, who did it and what they had seen, and old results kept as history | **partly**: sent by the server (`checks`, `current`), drawn nowhere | reader's Claim tab ("Checks"); missing from ledger.html | reader.html:487 | weekly |
| 8 | 0001; 0033; 0034 | Claim chip with four dots wherever a claim is named (note, map, manuscript, notebook artifact, library row, answer) | **partly**: live only on the Ledger page; `R/views/map/NotePane.tsx:28` unavailable; `R/views/library/LibraryTable.tsx:285` unavailable | many views | map, files-manuscript, notebook, library | weekly |
| 9 | 0013 d.3; 0012 | Promote a draft claim, a person's act, recorded with name and revision | **partly**: only when the agent asks (`H/src/write-tools.ts:162`); the button on the page is off (`ClaimPanel.tsx`, `Promote`) | Claim tab; context menu | ledger.html, context-menus.html | weekly |
| 10 | 0013 d.3 | Retract a source, and see what depends on it | **partly**: only through the agent (`H/src/write-tools.ts:203`); no screen starts it | no place decided in this group (ADR-0020 adds the proposal) | settings.html names it | rare |
| 11 | 0012 d.3; 0001 | Confirm a batch of checks a review produced | **built** `H/src/write-tools.ts:87`, but the card shows raw ids, `kind/id@revision` and internal outcome names, up to 160 of them in one paragraph | agent's card | none | rare |
| 12 | 0012; 0001 | Ask for a check of one claim, per dimension | **partly**: by asking in words; no control (no match for "Run checks" in R/) | context menu of a claim | context-menus.html | weekly |
| 13 | 0012 d.5 | See each review finding go from open to addressed to confirmed | **built** `ClaimPanel.tsx` (Trail) | Claim tab | ledger.html | rare |
| 14 | 0012 d.5 | Answer a finding, or re-check it | **not built** `LedgerShell.tsx` ("Answering a finding has no server method") | Review tab | ledger.html | rare |
| 15 | 0056 d.9 | Use a selected passage as evidence for a claim | **not built** `R/views/reader/SelectionPopover.tsx:97` | reader's passage panel | reader.html | weekly |
| 16 | 0013 d.8 | Turn a note into a draft claim, keeping the link | **not built**: no match for "draft claim" in R/ | note's context menu | context-menus.html:420 | rare |
| 17 | 0006 am. 3 | Review a quote that could not be located ("inconclusive"), never shown as a pass | **partly**: half-filled dot and the "Refuted or inconclusive" view; no list of items to settle and no action; the reader draws nothing for `needs-review` | no place decided | none | rare |
| 18 | 0006 am. 1 | See that a location check made with an older matching rule is no longer current | **not built**: the check record has no field (0006:101) | no place decided | none | audit |
| 19 | 0002 | Be told that a record was edited by hand, lost, or interrupted, and settle it | **not built** on screen: `S/ledger-service.ts` reports none of it; the engine and the `research` command have it | no place decided | none | rare |
| 20 | 0016 d.1 | On a result that came from code: what ran, whether it was reproduced, whether the code was reviewed (three separate answers) | **not built**: no review receipt in any ledger record (0016:5) | code session trace; the Run | agent.html (receipt row) | audit |
| 21 | 0016 d.3; §12.5 | Set a project rule: code review required for a deliverable | **not built**: no match | no place decided | none | rare |
| 22 | 0056 note | List the sources, runs and artifacts of the record | **not built** `LedgerSidePanel.tsx` (three checkboxes off) | Ledger side panel | ledger.html | audit |

### B. Getting data out of papers (ADR-0004)

| # | ADR | What the person can do or see | State | Where | Mockup | Need |
|---|---|---|---|---|---|---|
| 23 | 0004 | Extract a table with its original cells, units, missing values and corrections kept | **not built** `R/views/reader/ReaderToolbar.tsx:208` | reader toolbar and table region | reader.html (button only, no result) | weekly |
| 24 | 0004 | Turn a chart into data: calibrate axes, name series, correct points; the result is labelled estimated | **not built**: experiment M3 only | no place decided | none | rare |
| 25 | 0004 | Transcribe an equation: what was read and the clean LaTeX kept apart, with what is still doubtful | **not built**: experiment only | no place decided | none | rare |
| 26 | 0004 step 5 | Allow, once, sending one crop to an outside vision model, with its cost | **not built** | no place decided | none | rare |

### C. Open problems (ADR-0017). Nothing exists: no record kind in `packages/core` or `packages/ledger`

| # | ADR | What the person can do or see | State | Where | Mockup | Need |
|---|---|---|---|---|---|---|
| 27 | 0017 d.2-4, am. 1-2 | For a theme: its open problems, what later work did about each, when; confirmed links by default | **not built** | "the problem view", no place decided | none | weekly |
| 28 | 0017 am. 1 | Turn on the layer of proposed links, drawn differently | **not built** | same view | none | weekly |
| 29 | 0017 d.4, d.8 | Confirm, override or reject links one by one or in groups; merge or split problems, reversible | **not built** | no place decided | none | weekly |
| 30 | 0017 d.6 | Ask for the gaps of a theme; look for resolutions with a depth and a budget chosen by the person | **not built** | no place decided | none | rare |
| 31 | 0017 d.7 | Read the analysis and quotes a proposed link rests on | **not built** | with the proposal | none | weekly |
| 32 | 0017 d.1 | Coverage gaps of a theme (few sources, empty years, no full text) and send one to a literature search | **not built** as a theme view (whether Bibliometrics covers part: not verified) | no place decided | none | rare |
| 33 | 0017 am. 3 | The measured agreement of the model with a person, with its set and date | **not built** | with the proposals | none | audit |

### D. The agent

| # | ADR | What the person can do or see | State | Where | Mockup | Need |
|---|---|---|---|---|---|---|
| 34 | 0012 d.1; 0013 d.17 | Talk to one agent; sessions listed by kind (research, literature, code) | **built** `R/views/agent/SessionList.tsx` | Agent activity | agent.html | daily |
| 35 | 0013 d.17; 0029 d.11 | Read what it did in plain words | **partly**: plain only in grounded sessions; other sessions print the tool identifier (`R/views/agent/Conversation.tsx:114`) | conversation | agent.html | daily |
| 36 | 0012; 0013 d.16 | See background work, its time and result, and cancel it | **partly**: row and clock (`Conversation.tsx`, `WorkRow`); its detail always says "No details were reported"; no cancel of one task | conversation; Tasks drawer | agent.html, notifications.html | weekly |
| 37 | 0012 d.3 | Ask for an independent review and read where the reviewers agree and disagree | **partly**: `review_panel` runs (`H/extensions/delegation.js`), the screen shows only a row "Independent review" | no place decided for the comparison | none (notify.js links "2 reviewers" to the claim) | rare |
| 38 | 0012 d.4; 0013 d.21 | Choose model and thinking per kind of work | **partly**: `R/views/settings/Models.tsx`; panel size and members unavailable (`:251`, `:403`) | Settings, Models | settings-models.html | rare |
| 39 | 0012 d.4 | See that a task raised its own thinking, and why | **not built**: recorded (`H/src/delegation/service.ts:165`), drawn nowhere | no place decided | none | audit |
| 40 | 0012 | Confirm the relaunch of an identical task | **built** `H/src/delegation/override.ts:18`; the card says the internal role name before the server cleans it | agent's card | none | rare |
| 41 | 0012 d.6 | Write as a flow: draft, independent review, comparison, your decision | **partly**: a prompt, `H/prompts/draft.md`; no entry on screen | no place decided | start.html (workflow "write a manuscript") | rare |
| 42 | 0013 d.17; 0016 | Code session tied to a repository | **partly**: the kind exists, no repository can be chosen (`R/views/agent/NewSessionMenu.tsx`), and `GS_SESSION_KIND` is set by nothing in the app, so the code prompt never loads (see 3.9) | New session menu, session header | agent.html | rare |
| 43 | 0059; 0026 d.5 | See which project knowledge a code session can use, and what is missing | **partly**: chip says "not reported" (`SessionView.tsx:147`) | session header | agent.html | audit |
| 44 | 0026 d.1, d.4 | See which source answered (memory, library, online, own knowledge); a claim about the library with no search is flagged | **partly**: grounded research sessions only (0066 settlement 7); not for code | trace | agent.html#grounded | weekly |
| 45 | 0014 d.1 | Say "shorten this" and the agent knows what is open and selected | **partly**: the card is written in `H/src/workspace.ts:536`, but nothing in the app writes `GS_UI_STATE`, so it never reaches the agent (see 3.8) | not a screen item; no place | none | daily |
| 46 | 0014 d.2, am. 3 | Hand the agent an item with `@` | **not built**: no picker and no resolver; yet the composer invites it (`R/views/agent/Composer.tsx:184`, "Mention @ a source or a note to narrow the answer to it") | composer | manuscript-comment.html only | daily |
| 47 | 0014 d.6, am. 4 | See what it read, apart from what the answer cites; an answer naming what it never read is marked | **not built** outside citations of grounded answers | trace; "Show what it read" menu | context-menus.html | weekly |
| 48 | 0014 d.4 | Ask for a sweep ("go through all comments") and get a report | **partly**: by delegation; no report opens on screen | Tasks, "Open report" | notifications.html | rare |
| 49 | 0024 d.5 | List, edit and delete what the agent remembers of this project | **not built**: no match for engram or memory_ in S/ or R/ | "the UI", no place decided | none | rare |
| 50 | 0024 d.6 | See that memory is unavailable | **partly**: told to the model (`H/extensions/memory.js`), not to the person | "the trace and the UI", no place | none | rare |
| 51 | 0045; 0066 am. | Use another agent (Claude Agent, Codex, Gemini CLI...) | **not built** in the app: driver only (`packages/driver/src/acp.ts`) | no place decided | none | rare |

### E. Proposals and confirmations

| # | ADR | What the person can do or see | State | Where | Mockup | Need |
|---|---|---|---|---|---|---|
| 52 | 0013 d.3 | Answer the agent's question or confirmation | **built** `R/views/agent/DialogCard.tsx`, also in docks through `SessionTranscript.tsx` | conversation | agent.html | daily |
| 53 | 0046 + am. | See the change itself before confirming; refused if the file moved; a long one says what it leaves out | **partly**: notebook cells only; the plain card carries text and says "The request carries a title and a message only" (`DialogCard.tsx:56`); not tied to a revision | same card | agent.html | daily |
| 54 | 0052 d.1-3 | Allow or deny the agent's cell edit or run, with "Don't ask again" and its scope | **built** `R/views/agent/DialogRemember.tsx`, `H/src/notebook-gate.ts` | notebook's Agent tab | notebook-agent-confirm.html | daily |
| 55 | 0052 d.4 | See and forget what is remembered | **built** `R/views/settings/NotebookPermissions.tsx` | Settings, Tools and packages | settings-tools.html | rare |
| 56 | 0013 d.4; 0014 d.5 | Accept or reject a proposed change to the manuscript, seen as a diff | **built** `R/viewers/manuscript/Proposals.tsx` (Discuss and the evidence row unavailable) | Files, Proposals tab | files-manuscript.html | daily |
| 57 | 0013 d.4 | The same for any other file (note, data, code) | **not built** and hidden: the agent can record it (`H/extensions/proposals.js`), the server lists only `.tex` (`S/manuscript.ts:289`), `R/views/files/DockAgent.tsx` says "not available yet" | Files, Agent tab | files.html | weekly |
| 58 | 0035; 0026 | Accept or reject a finding of a code session as a note | **not built** (0035:19) | end of the turn in the session | agent.html | weekly |
| 59 | 0013 d.4; 0033 am. | Accept or reject nodes proposed on a map | **not built** `R/views/map/MapCanvas.tsx:65` | on the canvas; Agent button with a count | map.html | weekly |
| 60 | 0033 am. | For a cell the agent wrote: run, edit, discard, and which session and run wrote it | **partly**: three buttons live (`R/views/notebook/CellView.tsx:612-636`); session and run not shown | on the cell | notebook.html | daily |
| 61 | 0013 d.14 | Accept a package or a setting the agent proposes | **not built** `R/views/environments/EnvironmentsShell.tsx:521` | Environments, "Needs your attention" | environments.html | rare |
| 62 | 0014 d.5 | See a proposal is out of date, with what changed, and ask to redo it | **partly**: marked stale, Accept off (`Proposals.tsx`); what changed is sent (`changed`) and not drawn; no redo | proposal card | none for the state (0034:42) | weekly |
| 63 | 0035 am.; 0014 d.5 | Rejected proposals are kept in the record of decisions | **partly**: decision files are kept (`H/src/proposals.ts`); no screen shows them | no place decided | none | audit |
| 64 | 0013 d.13 | Allow one sandboxed command, seeing what it may touch | **built** `H/src/compute-tools.ts:58` (as text) | agent's card | none | rare |
| 65 | 0013 d.3, d.14 | See what always asks, and which questions may be turned off | **not built**: Settings, "Permissions and sandbox" has no route (`R/views/settings/SettingsShell.tsx:21`) | Settings section | settings.html | rare |
| 66 | 0013 d.20 | Do all of this with no model: "the ledger views and confirmations" work | **partly**: views yes; promote, retract and record checks exist only as agent tools | everywhere | — | weekly |

**Tally (66): built 12, partly 24, not built 30.**

**Only internal, nothing for the screen:** ADR-0002's transactions, journal and index; ADR-0003 (roadmap); ADR-0012 d.7-8 (subprocess, adapter) and the tool loadouts; ADR-0014 d.3 (search tools, limits); ADR-0016 d.4; ADR-0017 d.7, d.9 (two-stage classifier, case sets); ADR-0024 d.2-4 (Engram, isolation, blind agents); ADR-0026 d.2-3 and its updates (bridges, lazy tools); ADR-0045's protocol. A person needs no word of these.

## 2. Overridden

| Earlier | Later | What survives |
|---|---|---|
| ARCHITECTURE D5, §9.2: delegate by context, never "because the role exists" | ADR-0012 d.1 | Delegation by kind of task. The old test still decides panels and fan-out |
| ADR-0013 d.8, Engram "is bridged, never the store" | ADR-0024 | "Notes stay files" and "a note is not knowledge" survive. Whether the two bridge features survive is unclear, see 3.5 |
| ADR-0024 d.2 "every agent gets the same tools" | ADR-0024 d.4 and its correction | Search and read for scout; no memory for the reviewers |
| ADR-0017 d.4: map "with every proposed link marked as proposed", a "confirmed-only mode" | ADR-0017 am. 1 | Confirmed is the default, proposed is a layer turned on. No stored status, grouping by theme: unchanged. **The index (`docs/decisions/README.md:25`) still says the old default** |
| ADR-0017 d.4 wording "no resolution among N sources..., searched on providers P up to date D" | am. 2 "no resolution recorded in this library (N sources)" | The new sentence; providers and date are no longer in the phrase, not said whether they are shown elsewhere |
| ADR-0033 d.2: Run, Edit and Discard of an agent's cell are unavailable | the code, and ADR-0064 / 0052 work | The buttons are live; the origin of the cell is still to build |
| ADR-0033 d.3 on Backlinks | its am. 2026-12-10 | Maps and notes count; claims and conversations still to add |
| ADR-0034, `manuscript.html` | owner 2026-12-10 | `files-manuscript.html` is the specification: tabs Build, Proposals, Comments, Agent. **No Claim and no Review tab there** |
| ADR-0035 "no proposal is added" | its am. | The card is to be built; until then it is not drawn |
| ADR-0046 "in agent.html, unavailable note" and ADR-0066 settlement 2 "the card stays plain text" | ADR-0046 am., ADR-0066 am. 2026-12-10 | The diff is built before the release, tied to the revision |
| ADR-0066 §2 "what stays out" (Ledger page, ACP...) | ADR-0066 am. 2026-12-10 | A list of what is built after the journey |
| ADR-0013 d.12, d.5 and others | 0061, 0060, 0068 | Outside this group |

**Stale status lines:** ADR-0052 and its index row say "not built"; it is built (`DialogRemember.tsx`, `NotebookPermissions.tsx`). ADR-0001 and 0002 say "not implemented" and then name the code. ADR-0033's "no method for a claim's checks" and ADR-0034's are out of date since `ledger.claim`; the unavailable texts "Claim bindings have no server method" (`FilesShell.tsx:492`, `NotebookDock.tsx:120`) are still true of *bindings*, not of claims.

## 3. Contradictions

1. **One agent, or many (owner must decide).** ADR-0013:368 "A person talks to one agent, the orchestrator... the UI never names an internal agent"; ADR-0013:69 "The UI talks to the orchestrator only". Against ADR-0045:63 "Any ACP agent can drive the workbench through one adapter", which ADR-0066's amendment puts in the release. The later record does not say it changes d.17. Is an external agent a replacement for the agent, a kind of session, or a provider? Until decided it has no place on screen.
2. **Asking every time, or remembering.** ADR-0045:35 "`allow_always` is the agent's to remember, and our policy is per-request" against ADR-0052:19 "Checked with an approval, later ones of the same kind proceed without asking". They cover different agents, so both stand, but the same person would meet a card that remembers and one that does not. Owner to decide if external agents get the same card.
3. **Every write is a proposal, or a question that blocks.** ADR-0013:70 "Every agent change to a manuscript, a map or a note arrives as a pending proposal"; ADR-0046:11 "A person approves an agent's change through one card"; ADR-0052:19-27 lets a cell change proceed with nobody present. By the later-record rule: notebook cells follow 0052, manuscript, map and note follow proposals. ADR-0046's example (`analysis/qc.py`, a code file) falls between the two: a confirmation there, a proposal in `files.html`. **Owner must decide** which one an ordinary project file uses. It matters: a proposal is a file that survives; a question lives in memory and is lost when the app closes (`S/agent.ts:423` saves `needs_you` as `idle`, and `dialogs` is not in the saved object).
4. **Who may promote a claim.** ARCHITECTURE.md §24.3 "El agente puede promover dentro de su grant y política" and §12.5 `claim_promotion = 'auto' | 'human_confirmed'`, against ADR-0013:69 (human confirmation covers "promoting a draft") and `settings.html:265` "Always on... cannot be turned off". The ADR is later and the code obeys it. Prevails: always a person. The architecture text should say so; no setting is needed.
5. **Bringing agent memory into notes.** ADR-0013:176-178: observations "are imported as note proposals", and notes "marked 'share with code agents'" are copied out. ADR-0024:26 "Notes are not copied into it by default", and it supersedes "the part that says Engram is only an optional bridge" (line 6). Neither feature is built, listed in all-records or drawn. **Owner must decide**; dropping both is simplest, and ADR-0024:64 already allows doing it by hand.
6. **A note from an answer, or a proposed note.** ADR-0029:32 rejects a proposal for text the person selected ("a proposal queue would add a step and a second place to look"); ADR-0035 am. requires a proposal card that writes a note. Both stand (person picks versus agent offers), but they are two cards that make a note in one conversation. Compatible, needs one look.
7. **Tool names in the conversation.** ADR-0029 d.11 "The conversation speaks in work, never in tool names... The same wording applies to the other sessions", against the app, which prints `<code>{item.tool}</code>` (`Conversation.tsx:114`). ADR-0029 prevails: a defect, and in no unit of all-records.
8. **The context card is said to be built.** ADR-0014:5 "the context card... added when the workbench writes `GS_UI_STATE`", and `all-records.md` A5 ticks work on it. No file in `packages/*/src`, `scripts` or `tests` writes that variable; only the extensions read it (`H/extensions/workspace.js:44`). So "this paragraph" means nothing to the agent today. Not observed at run time.
9. **Code sessions are said to be built.** ADR-0013 (line on 17) "Built: research and code sessions"; ADR-0035 and 0059 build on them. `GS_SESSION_KIND` is read in `H/extensions/delegation.js:29` and set nowhere in the app, so a code session runs with the research prompt and no repository. Not observed at run time.
10. **Read-only pack that writes.** ADR-0013:373 "A grounding tool pack, read-only" and the session text "Read-only", against ADR-0026:16, which adds `memory_save` and `propose_change`. ADR-0026 prevails; the screen's "Read-only" is about the record, and should say that.
11. **Works with no model.** ADR-0013:293-298 lists "the ledger views and confirmations" among what works with no agent; promote, retract and record checks exist only as agent tools. ADR-0013 stands: these acts need their own button.
12. **Sources and runs in the Ledger.** `ledger.html` draws a "retracted" claim (C-018) and drafts with findings; the ADR-0056 note says neither exists. The note prevails, but the mockup still shows them.

## 4. Incomplete

- **Claim tab.** `ledger.html` shows statement, promotion and findings, but not the evidence or the checks; `reader.html` shows both. One panel should have all: what is claimed, what supports it, what was checked. The data is already sent.
- **Birth of a claim.** Drafts come only from the agent (`evidence_extract_claims`). Writing one by hand, from a passage or from a note, has no form.
- **Death of a draft.** "Discard draft…" is in a context menu only; no record decides it and nothing implements it.
- **Findings.** No decision says how a person raises, answers or closes one.
- **"Needs review" (0006)** has no list, action or end. Same for ledger damage (0002): no place, no words.
- **ADR-0004:** charts, equations and the one-time permission have no page, no entry and **no unit in all-records** (B2 covers only "Extract table"). Where an extracted table goes (Files? notebook? evidence?) is not said.
- **ADR-0016:** the review receipt in the Run, and the project rule, have no unit in all-records.
- **ADR-0012:** the comparison of an independent review has no place; no unit covers it, nor the writing flow.
- **Settings, "Permissions and sandbox":** the page that says what always asks. A mockup exists; no unit names it (H2 stops at d.22-28).
- **Code session's repository step**, and the grounding report that would retire ADR-0059's two allowances: no unit.
- **ADR-0017:** no place, no entry, no empty state; starts with an experiment on one theme.
- **ADR-0024:** no place. The type of a memory and what "edit" may change are not said.
- **ADR-0045:** no way to add, choose or sign in an agent; what happens to grounding, memory and notebook tools (it has none until an MCP server exists, 0045:71); steering is refused.
- **ADR-0014 mentions:** which kinds can be mentioned, and the picker. The composer already promises it.
- **Questions lost on restart:** no record says what happens to an unanswered confirmation when the app closes.
- **History of decisions:** kept in files, reachable by nobody.
- **Decide twice:** accepting a manuscript proposal opens a second dialog "Accept this change?" (`R/viewers/manuscript/DecideDialog.tsx`). No record asks for it; ADR-0014 d.5 needs one decision.

## 5. Pressure on shared surfaces

### 5.1 By surface

| Surface | What these records add | Count |
|---|---|---|
| Activity bar | Agent, Ledger (both there). Possible new: open problems | 2, maybe 3 |
| Side panels | Agent: 3 groups. Ledger: 5 sections (kind, check state, scope, review, saved views) with 4 + 5 + 1 + 2 + 6 controls | 8 sections |
| Main tabs | Ledger, Drafts to promote | 2 |
| Dock tabs | Agent, Review and Claim repeated: Review and Claim are in Library, Discover, Keywords, Review queue, Taxonomy, Vocabulary map, Files, Notebook, Reader and Ledger (`R/`, tab lists). **Review does nothing in any of them; Claim works only in Ledger** | 3 names, in 10 docks |
| Session header and composer | "Writes need you" chip, grounding chip, options, library, environment, repository, branch, state, model, thinking, attach, `@` | 12 |
| Conversation | tool rows, work rows, question card, remember card, diff card, proposal card, citations, note from an answer, "what it read" | 9 |
| Status bar | claims and drafts, open findings, agent cells not run, tasks running | 4 |
| Notifications | needs you, done, failed, started | 4 kinds |
| Settings | Models (panels), Permissions and sandbox, remembered permissions, agent memory (no place), external agents (no place) | 5 |
| Context menus | claim or ledger row (9 items, a 5-item submenu), "Ask the agent" on most objects of the identity table, "Turn into draft claim", "Link output to claim", "Show what it read" | 5 kinds of entry |
| Start screen | composer, "agent plans first" promise | 1 |

### 5.2 Every place where something waits for a person

**The agent asked and is stopped (a card in its session):**
1. Import selected works (`H/src/discover-tools.ts:511`)
2. Import a saved run (`write-tools.ts:267`)
3. Accept a candidate (`candidates-tool.ts:196`)
4. Promote a draft claim (`write-tools.ts:162`)
5. Record checks (`write-tools.ts:87`)
6. Retract a source (`write-tools.ts:203`)
7. Vocabulary: bind keywords, decide a pair, undo, approve a taxonomy, add project keywords (`write-tools.ts:342`, `curation-tools.ts:123,157`, `taxonomy-tools.ts:93`, `H/extensions/keywords.js:27`)
8. Two authors, or an affiliation (`curation-tools.ts:197,301`)
9. Rename a library (`libraries-tool.ts:85`)
10. Run a sandboxed command (`compute-tools.ts:58`)
11. Relaunch an identical task (`delegation/override.ts:18`)
12. Decide a proposal from the chat (`proposals.ts:232`)
13. Edit or run a notebook cell (`notebook-gate.ts`)
14. A free question: choose, type, edit (`DialogCard.tsx`)

**Something was left for later (kept until decided):**

15. Manuscript proposals: Files, Proposals tab. Built
16. Proposals on other files: recorded, **shown nowhere**
17. Note from a code session: conversation. Not built
18. Nodes on a map: canvas and a counter. Not built
19. Agent's cells not run: on the cell, dock count, status bar. Built
20. Packages: Environments, "Needs your attention". Not built (always 0)
21. Vocabulary pairs, inferred keywords, proposed themes: Library, Review queue. Built
22. Documents to review: Library, Imports, and the folder import review. Built
23. Search results judged by the agent: Discover. Built
24. Draft claims to promote: Ledger, "Drafts to promote" tab, saved view, checkbox and status bar (four entries to one list). List built, act not
25. Open findings: Ledger. List built
26. Coming from other records: retraction proposals (0020), problem links (0017), screening and extraction cells (0019), blocked style proposals and comments (0022, 0034), readiness items (0023), quotes to re-locate (0006), damaged records (0002), a key to enter (0013 d.16)

**Today there is no sign outside the session** that the agent waits: "Needs you" shows in the session list and header (`SessionState.tsx:8`) and in Discover's panel, no badge on the activity bar, no bell. The card itself also appears in the docks of Notebook, Discover and Reader (`SessionTranscript.tsx`).

**Can one place serve them all? Yes, as a list that leads there, not as the place to decide.** The records give the shape: d.16 defines the center, its badge "counts only what needs you", a row has "no dismiss, only Later" (`identity.md:117`), and "Opening it goes to the result" (0013:409). Three different things should look different there:
- *the agent is stopped* (1-14): few, urgent, answerable in the row itself when the card is small;
- *proposals* (15-20, 24): one card, one pair of verbs (`identity.md`: "The same card is used for manuscript edits, notes, map nodes and library changes");
- *work queues* (21-23, 25, screening, problems): may hold hundreds; one row with a number, never one row each, or the list is useless.

## 6. What can be merged or hidden

**Same thing, two names or places**
- Confirmation, proposal, "Needs your attention", draft and pending pair: all are "the agent suggests, you decide". One card, verbs **Accept / Reject** throughout. Today: Confirm/Cancel, Allow/Deny, Accept/Reject, Promote, Run/Discard.
- "Drafts to promote" as tab, saved view, filter and status item: keep one.
- "Review" means four things: comments on a text, findings on a claim, the vocabulary queue, and the agent's independent review. Keep it for one (manuscript comments); findings belong inside the claim.
- Check states: "supported / refuted" (mockups of notes, agent, manuscript) and "pass / fail" (Ledger, code). One set of words is needed; ADR-0001's are pass, fail, inconclusive, not run.
- Agent tab per view and the Agent activity: the same session seen from two places (0013 d.17 says so).
- "Ledger" and "Research record".
- Remembered notebook permissions (Settings, Tools) and "Confirmation required for" (Settings, Permissions): one page.

**Can go behind one entry**
- Review and Claim tabs: show Claim only when a claim is involved, Review only where comments exist. No ADR in this group requires empty tabs; `identity.md` ("Agent, Review and Claim tabs") and the mockups do, so the owner must change those pages. The manuscript already dropped them.
- The Ledger page: list and one claim panel first; dimension bars, scope, findings steps, sources, runs and artifacts under "Filters" or details.
- Session header: library, environment, repository, thinking and grounding in one "About this session" popover.
- Model, thinking and panel settings: a single choice first, the table of kinds of work under "Advanced".
- Memory, external agents, raised thinking, receipts, matching version, ledger damage: Settings or details; the last only when it happens.
- Tables, charts and equations from a paper: one "Extract" action on a region.
- Asking for the gaps of a theme: an action on a theme, not a new activity.

**What the records say must not be hidden or removed**
- "no global scientific `verified` is derived from them" (0001:15). A summary mark per claim must never read as one verdict: a single colour or word breaks it. The four dots, or "2 of 4 checks done", do not.
- "Preserve counterevidence and simultaneous support/refutation" (0001:17): show what refutes next to what supports.
- "`inconclusive` is a visible item for the person to review, never drawn as a pass" (0006:99).
- "A diff too long to show says how many lines it leaves out. It is never cut without saying so" (0046:70).
- "Unavailability is visible... Nothing falls back silently to 'no memory'" (0024:31).
- "marked stale and shown with what changed, never applied to different content" (0014, d.5).
- Proposed links "a separate layer the person turns on, drawn differently, so a map made by a model never looks settled" (0017:176). "Never 'unsolved'" (0017:177).
- Estimated chart values are labelled estimated (0004:63); "unknown costs remain unknown, not zero" (0004:23).
- "*Needs you* cannot be silenced in the app, only outside it" (0013:411). "A notification never steals focus and never runs anything by itself" (0013:409).
- Panels are "never... a gate on every answer" (0012:52): do not present an independent review as a required step.
- "Edits and runs are remembered separately" (0052:23); "Reading a notebook never asks" (0052:25).
- "Agent-initiated... run in a sandbox, or do not run" (0013:445): its state stays visible.
- ADR-0066:45 "Nothing is removed from a screen" (what a mockup draws stays, unavailable). This rule makes much of the clutter; moving something needs a mockup change by the owner, not an ADR.

## 7. Where `all-records.md` is wrong or short for this group

- F3 lists ADR-0052 "where it is not built": it is built.
- A5 says the context card is kept up to date; nothing feeds it in the app (3.8).
- C1 covers the session card; proposals on other files (row 57) are in no unit, and they are the ones a person cannot see at all.
- No unit for: rows 5, 11 (card text), 14, 16, 18-21, 24-26, 35, 37, 39, 41-43, 62 (what changed, redo), 63, 65, and the evidence and checks missing from the Ledger's own Claim tab.
- H2 (notifications centre) comes near the end, but C1-C3, G4-G6 and E3 each add a queue that needs it. Building it before phase C gives each of them a place.

## Not verified

Run-time behaviour of anything; whether Bibliometrics already shows part of row 32; whether the `research` command settles ledger damage in full; the rest of ADR-0013 (d.5, 9-11, 15) and of the records quoted in section 5.2 item 26, which belong to other groups.
