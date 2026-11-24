# ADR-0033 — Maps, notes and notebooks draw agent proposals, claim chips and backlinks that no server method serves yet

**Date:** 2026-10-30
**Status:** Proposed (the owner's decision, 2026-10-30: build the structure of the mockups, draw what has no method behind it as unavailable, and allow only the data-bearing names below to differ)
**Implementation:** the Maps and notes view (`packages/workbench-app/src/renderer/views/map`) and the Notebooks view (`.../views/notebook`) follow `docs/design/mockups/map.html` and `notebook.html`. The parity seeds `tests/ui/src/map-parity.ts` and `tests/ui/src/notebook-parity.ts` give the project the mockups' maps, notes and notebooks.
**Supersedes:** — (it narrows what ADR-0013 decisions 4 and 8 leave unbuilt in these two views)
**Related:** [ADR-0013](0013-desktop-workbench.md) decision 4 (the agent's writes are proposals) and decision 8 (one notes system, links, derived index, maps); [ADR-0030](0030-one-notes-space-tagged-by-vocabulary-and-free-tags.md) (the notes space); [ADR-0016](0016-ledger-and-code-harness.md) (the ledger is the only authority on claims)

## Context

`map.html` and `notebook.html` draw four things that nothing in the server can produce today:

- **Nodes the agent proposed** on a canvas, with Accept and Reject, and an Agent button that counts the proposals waiting.
- **Claim chips** (`C-004` with its four states) in a note, on a canvas card and under a figure kept as an artifact. The ledger has no method that a view can ask for a claim's checks.
- **Backlinks** under a note: the derived index of ADR-0013 decision 8 does not exist, so no method says which maps, claims or conversations link to a note.
- **A notebook cell written by the agent and not yet run**, with Run, Edit and Discard, and a dock collapsed to a rail with the Agent, Review and Claim panels.

Everything else on these two screens has a method (`map.*`, `notebook.*`, `files.*`) or is plain structure.

Load-bearing: the agent's changes are proposals that a person accepts (ADR-0013 decision 4); the ledger is the only authority on a claim (ADR-0016); an interface never invents a proposal, a claim or a count it does not have.

## Decision

1. **The structure and the controls are built exactly as the mockups draw them,** with their markup, class names, copy and icons. Where there is no method, the element is present and drawn unavailable (`aria-disabled`, the reason in words, from `ui/Unavailable.tsx`). Nothing is left out and nothing is invented: no proposal, claim or backlink is ever made up.
2. **An agent's cell is drawn from the file.** A code cell whose metadata says `{"kinquiria": {"origin": "agent"}}` is drawn as the mockup's cell written by the agent (its bar, its name, its Run, Edit and Discard buttons), and the three buttons are unavailable: the server cannot yet accept, run in a sandbox or discard such a cell as a proposal. A cell without that metadata is an ordinary cell.
3. **The only allowed differences from the mockups' structure are two accessible names that carry data the app cannot have,** each named in `tests/ui/parity-allowlist.json` with this decision as its reason:
   - the **Backlinks** button of a note (the mockup's name carries a count of three; the app has no index to count from, so the button is drawn unavailable and shows no number);
   - the **table of a cell's output** (the mockup's table is named "First five rows of coupons"; a stored output has no caption, so the app names it "Table output of cell N", by its cell, and draws the table from the HTML the output stores, reading only the text of its cells).

   The claim chips are drawn unavailable and say so in their name; the structural gate does not compare them, so they need no allowance. The Agent button of a map shows what is true (no proposals are waiting), and the Agent button of the dock rail shows how many cells of the open notebook say the agent wrote them.
4. **Differences of data are not differences of structure.** The names of the maps, notes and notebooks, their text, their cells and their outputs come from the project, and the parity seeds put the mockups' own into the test project. The cards of a canvas are records, like the rows of a table, and are not compared one by one.
5. **Controls the mockups do not have are removed,** not kept as an "accessible alternative": the Save button of both views (a person saves with Ctrl+S or ⌘S; the unsaved mark remains on the tab), the Nodes list of a map, and the per-cell Clear output button. Keyboard access to a cell is the cell itself: it takes the focus, Enter edits its source, Escape leaves it.

## Consequences

- The two screens pass the structural parity gate with exactly the four allowlist entries of decision 3 (two names, each as missing and as extra), in light and dark.
- A person cannot save from a button, and cannot edit a map by list. Both follow from the mockups; if the owner wants either back it needs a mockup first.
- When a server method for backlinks lands, the two Backlinks entries leave the allowlist in the same change that wires the button. When one for proposals, claims or agent cells lands, the element drawn unavailable is wired, and decision 2's metadata convention is replaced by the method's own record.
- The metadata key of decision 2 is a convention of the view, not of the server; it is not written by anything today.

## Amendment (2026-11-24): allowlist count

Consequences say four entries on two screens. In `tests/ui/parity-allowlist.json` today **2** entries cite this record, both on screen `notebook` (the table output of a cell, missing and extra). None is on screen `map`, and none is for the Backlinks button.
