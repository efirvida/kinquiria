# ADR-0034 — The Manuscripts view draws review comments, tracked changes, claim chips and a rendered PDF that no server method serves yet

**Date:** 2026-10-30
**Status:** Accepted (2026-12-10, acceptance review; the rule is in force; the review layer to build before the first version is released). History: Proposed (the maintainer's decision, 2026-10-30: build the structure of the mockup, draw what has no method behind it as unavailable, and allow only the data-bearing names below to differ)
**Implementation (2026-12-10):** the manuscript is a viewer of the document host since ADR-0060: `renderer/viewers/manuscript/ManuscriptViewer.tsx`, compared by the parity gate with `files-manuscript.html`. The build is real since phase M (ADR-0068), so decision 3's "no TeX toolchain" no longer holds. `tests/ui/parity-allowlist.json` has no entry that cites this record.
**Supersedes:** — (it narrows what ADR-0013 decisions 4, 5, 7 and 20 and ADR-0022 leave unbuilt in this view)
**Related:** [ADR-0013](0013-desktop-workbench.md) decision 4 (the agent's writes are proposals), decision 5 (the manuscript editor), decision 20 (the TeX toolchain is not shipped); [ADR-0022](0022-writing-assistance-in-the-manuscript-editor.md) (writing assistance in the editor); [ADR-0016](0016-ledger-and-code-harness.md) (the ledger is the only authority on claims); [ADR-0033](0033-map-and-notebook-agent-proposals-claims-and-backlinks-not-built.md) (the same rule for maps and notebooks)

## Context

`manuscript.html` draws five things that nothing in the server can produce today:

- **Review comments** with authors, quotes, threads, Reply, Resolve and Re-anchor, and the markers that show them in the margin of the source.
- **A person's tracked change** (a replaced word) with Accept and Reject, and an Editing / Suggesting switch that turns the editor into one that writes tracked changes.
- **Claim chips** (`C-007` with its four checks) in the text and on a proposal. The ledger has no method that a view can ask for a claim's checks.
- **The agent's proposal as a ghost inside the text,** with its own Accept and Reject. The server has proposals that replace a quote or create a file, and shows them in the Review panel; it has no insertion after a line.
- **The rendered page of the PDF** (title, abstract, headings). `manuscript.build` says the TeX toolchain is not shipped (ADR-0013 decision 20), so there is no page to show.

Everything else on the screen has a method (`manuscript.*`, `files.*`) or is plain structure.

Load-bearing: the agent's changes are proposals that a person accepts (ADR-0013 decision 4); the ledger is the only authority on a claim (ADR-0016); an interface never invents a person, a comment, a claim or a page it does not have.

## Decision

1. **The structure and the controls are built exactly as the mockup draws them,** with its markup, class names, copy and icons: the tree of the manuscript's folder and the outline, the open files as tabs (a close mark on the one being read, a dot on a file with unsaved changes), Build PDF, the comment and note buttons, the Editing / Suggesting switch, the Review panel with its count and its All / Changes filter, the Agent and Claim panels. Where there is no method, the element is present and drawn unavailable (`aria-disabled`, the reason in words, from `ui/Unavailable.tsx`). Nothing is left out and nothing is invented: no person, comment, claim or page is ever made up.
2. **Any text file of the manuscript's folder opens in a tab.** A `.tex` file is edited and saved through `manuscript.*`; any other text file (the bibliography) is shown read-only through `files.read`.
3. **The only allowed differences from the mockup's structure are the accessible names and states that carry sample data the app cannot have,** each named in `tests/ui/parity-allowlist.json` with this decision as its reason:
   - the **Reply, Resolve and Re-anchor…** buttons and the **Accept and Reject of a person's tracked change**: they belong to the cards of people and comments in the Review panel (the mockup's cards are named after their authors), which the app does not have; the panel says so in one unavailable block;
   - the **order of the Review panel's controls**, which follows from those cards being absent;
   - the **gutter buttons of comments** ("2 comments on line 15, by Priya Nair and Tomás Herrera", "1 comment on line 16, by Ines Karlsson");
   - the **agent proposal's ghost buttons** ("Accept agent proposal: insert this sentence", "Reject agent proposal"): the proposal is shown in the Review panel, where a person decides; an insertion in the text needs the tracked-change model above;
   - the **pressed state of Editing and Suggesting**: the mockup shows a document in Suggesting mode; the app writes the file directly, so Editing is the pressed one and Suggesting is drawn unavailable;
   - the **headings of the rendered page** (the paper's title, "Abstract", "1 Introduction"): the PDF pane says no page exists because the TeX toolchain is not shipped.
4. **Differences of data are not differences of structure.** The names of the files, their text and the proposals come from the project, and the parity seed puts the mockup's own files into the test project.
5. **Controls the mockup does not have are removed,** not kept as an "accessible alternative": the Save and Build buttons of the source pane (a person saves with Ctrl+S or ⌘S, and builds with Build PDF in the tab bar; the unsaved dot remains) and the list of manuscripts in the side panel (the tree shows the folder).

## Consequences

- The screen passes the structural parity gate with exactly the allowances of decision 3, in light and dark.
- A person cannot save from a button. This follows from the mockup; if the maintainer wants it back it needs a mockup first.
- When a server method for comments, tracked changes, claims or a rendered page lands, its allowances are removed from the allowlist in the same change that wires the element.
- The seed rejects the fixture's stale proposal, because the mockup has one waiting proposal and no state for a stale one; the app still shows a stale proposal as it did, with Accept off.

## Amendment (2026-11-24): allowlist count

Consequences say the screen passes with exactly the allowances of decision 3. In `tests/ui/parity-allowlist.json` today **0** entries cite this record; the three entries on screen `manuscript` cite `docs/design/identity.md#workbench-layout` (2, the splitters) and ADR-0013 decision 24 (1).

## Amendment: acceptance review (2026-12-10)

**Accepted.** Comments, tracked changes and ghost proposals were listed as waiting by ADR-0066 and are now built before the release.

**Decided by the maintainer (2026-12-10):** `manuscript.html` is retired; the specification of the manuscript is `files-manuscript.html` and its state pages. Decision 3's allowances for Reply, Resolve and Re-anchor go with the retired page: the app draws what `files-manuscript.html` draws. Done: `manuscript.html`, its styles and its tests were removed in one unit, after checking that nothing it draws is missing from `files-manuscript.html`; what is missing is asked of the maintainer, not dropped.

**To build:** the anchored sidecar for comments (shared with ADR-0022 layer 2), then Suggesting as a real mode. Until then the mode stays a disabled label that says it is not built.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Amendment (2026-12-24): where a comment or a suggestion is anchored

The design that decision "To build" of 2026-12-10 asked for before any code; it is also the sidecar of [ADR-0022](0022-writing-assistance-in-the-manuscript-editor.md) change 3.

**What existed.** A suggestion (`core/proposal.ts`) names its words by quote with optional context, and was bound to the revision of the whole file: any edit anywhere made every suggestion of that file out of date, so two could not be accepted one after the other. A note of the reader ([ADR-0056](0056-pdf-reader-and-annotations.md)) is anchored to a PDF that does not change under it. The locators of [ADR-0006](0006-structural-locators.md) already say how a text is quoted. Comments had nothing.

1. **One anchor for both:** the words (`exact`), up to 48 characters before and after them (`prefix`, `suffix`; more, up to 192, when that is needed to be the only place), and where they started (`start`), which only settles a tie. They are the selectors of ADR-0006. The `.tex` holds no mark: the file stays plain LaTeX.
2. **The place is looked for in the text there is, never stored as true.** One pure function finds it (`findPlace`, `packages/formats/src/text-anchor.ts`), in the server and in the editor. Line breaks and spaces do not count, so a paragraph that is wrapped again keeps its comments. In this order:
   - the same words, where what surrounds them agrees most; words that are elsewhere without any of their surroundings are not the place, unless they are long enough to be nobody else's;
   - other words between the same surroundings, when at least half of the words are still there: the passage was edited.
   - Otherwise, or when two places are equally good, **it lost its place**. Nothing is guessed: the card says *Lost its place* and the person chooses the place again.
3. **It keeps up with the edits.** When a manuscript changes, saved here or changed outside and seen by the watcher, the anchors of the comments that still find their place are written again as the text is now, so many small edits do not add up to a lost place. One that does not find it is left as it was: if the words come back, so does the comment. A suggestion keeps the anchor it was made with, because it is a record.
4. **Comments live beside the manuscript, not in it:** one JSON file for each conversation in the application's folder (`comments/`), written whole. It holds the words first commented on, the anchor, the kind, who said what and when, and who resolved it. A person deletes only what they wrote, and deleting removes it from the disk: a comment is a conversation and not evidence, so it is not append-only. The first comment cannot be deleted while others have answered it; it can be resolved.
5. **A suggestion for a `.tex` is bound to its passage, not to the file.** It is out of date when its exact words are not in their place any more, or when another file it was based on changed. This reads "each item it read" of [ADR-0014](0014-agent-access-to-workspace-knowledge.md) decision 5 as the passage; a suggestion is still never applied to other words than those it was made for. Notes and every other file keep the revision of the whole file. Undoing an accepted suggestion follows the same rule.
6. **A person's suggestion is the same record as the agent's,** with `author.kind: "person"`. While it waits it is a draft of theirs: changing it writes over it, and taking it back removes it. Decisions, and the words the agent proposed, are never rewritten.
7. **Suggesting.** The text on screen is the file with the person's own waiting suggestions in it; the difference between the two, by words, is their suggestions. The file is not touched and nothing is built until one is accepted. Changes with no more than two unchanged words between them are one suggestion.
8. **What the agent suggests is checked by code** ([ADR-0022](0022-writing-assistance-in-the-manuscript-editor.md) decision 2): the whole text before and after must have the same citations, references, labels, `\kq…` macros, formulas and numbers. The result is computed when it is shown and again when it is accepted; it is not taken from the record. A suggestion that changes one of them is **blocked**, unless it carries the words with which the person asked for that change. The application accepts those words only when they are in a message the person wrote in that conversation, and the card shows them with what changes.
9. **The agent does not write a `.tex`.** Its own file tools refuse one and name the tool that suggests.
10. **A file renamed or moved in the application** takes its comments and waiting suggestions with it. For one renamed outside, its comments follow when the old file is gone and the same words are in the new one.

**Not here:** the claim chips of the text, the preview of the PDF (E5), the language pair (E4), private notes on the text (built 2026-12-26: [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md), amendment of that day).
