# ADR-0062 — The notebook as a workplace: the dock with Variables, completions and line numbers, Ctrl+Enter, notes and kept outputs

**Date:** 2026-11-04
**Status:** Proposed (the owner's requests of 2026-11-04, built from `notebook-dock.html`, `notebook-note-artifact.html` and `environments-new.html`)
**Implementation:** the dock `views/notebook/NotebookDock.tsx` and `VariablesPanel.tsx`; the editor `CodeEditor.tsx` and `python.ts`; the kernel's `kernel_worker.py` (`complete`, `variables`, `inspect`) and `kernel.ts`; `packages/workbench-server/src/notebook-notes.ts` (notes and kept artifacts); `NoteDialog.tsx` and `Outputs.tsx`. Tests: `kernel.test.ts`, `notebook-notes.test.ts`, `notebook.test.ts`, `tests/ui/src/notebook-workbench.spec.ts`.
**Supersedes:** the notes and artifact rows of the ADR-0043 amendment of 2026-11-02 (Make a note, Keep as artifact are built; Make a reference is not)
**Related:** [ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md) (Monaco); [ADR-0044](0044-local-python-kernel-for-the-notebook.md); [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md); [ADR-0016](0016-ledger-and-code-harness.md) (nothing here is a claim); `AGENTS.md` §1.

## Decisions

1. **The dock is the dock of every other view** (the one `PanelToggles` collapses to a rail): Variables, Agent, Review and Claim. The right-hand strip of the notebook did nothing because the view drew its own unbuilt rail; it now draws the real dock. Variables comes first. The Agent tab counts the cells the agent wrote and nobody has run (the mockup's count); its panel starts a code session about the notebook with the first message, shows its trace and its confirmations, and the agent asks before it edits, adds or runs a cell. Review and Claim say what is missing, as everywhere.
2. **The Variables tab reads the kernel and never changes it.** The worker answers `variables` (names a person made, not modules, functions, classes or private names; type, a short summary, a size) and `inspect` (the first rows of a frame, a series or an array, or a clipped text). A question is answered only when no cell holds the kernel (`busy` otherwise, and the list stays as it was), never starts the kernel, and runs none of the person's code beyond naming a value. A tab at the side was chosen over one under the notebook because the dock already exists in every view.
3. **Completions come from the kernel, from the names it holds.** The worker uses `jedi` (which `ipykernel` brings) and `rlcompleter` without it. Line numbers, syntax colour (also in the read face), `Tab` to accept (left to the page when none is open, so the keyboard can always leave a cell) and Escape to close one are CodeMirror's.
4. **Monaco is not used in the cells, and the question stays open.** ADR-0060 plans Monaco for text files and asks whether it should replace CodeMirror in notebook cells. It is design only, a cell is many small editors, and the page's CSP forbids what Monaco's styles need; CodeMirror 6 is already in the notebook with a CSP-safe shadow root. The cell editor is behind `CodeEditor.tsx`, so replacing it is local.
5. **Ctrl/⌘+Enter runs the cell where it is; Shift+Enter runs it and goes to the next, or adds one at the end** (Jupyter's). A Markdown cell "runs" by being read again.
6. **Make a note** writes `notes/<slug>.md`: front matter with the title, tags, notebook, cell, output and run, then the person's words and the cell's code or the output (a table as CSV, a figure as the kept file). The tag field offers the vocabulary and the notes' own tags.
7. **Keep as artifact** writes the output of a cell (a figure as PNG or SVG, a table as CSV) to `artifacts/<name>.<ext>` with a sidecar `<file>.artifact.json`: the content hash, the notebook, cell, run, environment and lock digest. It does not touch the ledger, which cannot be written without a ledger of the project and which a note or a kept output is not a claim for. A manuscript includes the file where it is (`artifacts/…`), and the hash says whether it is still what the run made (`changed since kept`).
8. ~~**Make a reference stays drawn unavailable**~~ Superseded by [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md) (2026-11-04): *Make a reference* on a kept figure or table opens the dialog of `notebook-note-artifact.html` (Title, Source read-only, Create reference) and makes a note with no words of type `figure` or `table` in the project's Notes. On an output not kept it is drawn unavailable with the mockup's reason (needs the output kept as an artifact first). The mockup's copy "in Library" became "in Notes" at the owner's request.

9. **A second environment is made from the form of `environments-new.html`, and the default is chosen among several** (2026-11-04). The "+" of the Environments panel opens the same form a notebook with no environment shows (one component, `EnvironmentForm`; only its words, its proposed name, `Make this the default` unchecked and the way out, "Cancel", differ). The list shows the draft as its first row until it is created or cancelled. "Make default" in the header is live for a ready environment that is not the default, and says why when it is not. Both use methods that already existed (`environments.create`, `environments.setDefault`).

## Not built

The agent's cells proposed to the Agent tab beyond its count.

## Consequences

- The parity gate gains the pair `notebook-dock` and lists, with this ADR, what differs: the dock's rail items and width splitter, the Agent tab's count, the completions list of the editor, and the controls the mockup draws unavailable that are now built.
- Variables and completions need a Python kernel; with none, the panel says the kernel has not run.
