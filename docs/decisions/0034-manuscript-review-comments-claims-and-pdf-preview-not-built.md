# ADR-0034 — The Manuscripts view draws review comments, tracked changes, claim chips and a rendered PDF that no server method serves yet

**Date:** 2026-10-30
**Status:** Accepted (2026-12-10, acceptance review; the rule is in force; the review layer to build before the first version is released). History: Proposed (the owner's decision, 2026-10-30: build the structure of the mockup, draw what has no method behind it as unavailable, and allow only the data-bearing names below to differ)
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
- A person cannot save from a button. This follows from the mockup; if the owner wants it back it needs a mockup first.
- When a server method for comments, tracked changes, claims or a rendered page lands, its allowances are removed from the allowlist in the same change that wires the element.
- The seed rejects the fixture's stale proposal, because the mockup has one waiting proposal and no state for a stale one; the app still shows a stale proposal as it did, with Accept off.

## Amendment (2026-11-24): allowlist count

Consequences say the screen passes with exactly the allowances of decision 3. In `tests/ui/parity-allowlist.json` today **0** entries cite this record; the three entries on screen `manuscript` cite `docs/design/identity.md#workbench-layout` (2, the splitters) and ADR-0013 decision 24 (1).

## Amendment: acceptance review (2026-12-10)

**Accepted.** Comments, tracked changes and ghost proposals were listed as waiting by ADR-0066 and are now built before the release.

**Decided by the owner (2026-12-10):** `manuscript.html` is retired; the specification of the manuscript is `files-manuscript.html` and its state pages. Decision 3's allowances for Reply, Resolve and Re-anchor go with the retired page: the app draws what `files-manuscript.html` draws. To do: remove `manuscript.html`, its styles and its tests in one unit, after checking that nothing it draws is missing from `files-manuscript.html`; what is missing is asked of the owner, not dropped.

**To build:** the anchored sidecar for comments (shared with ADR-0022 layer 2), then Suggesting as a real mode. Until then the mode stays a disabled label that says it is not built.

Accepted here means the design intent is accepted (README of this folder). By the owner's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.
