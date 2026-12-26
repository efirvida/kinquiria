# ADR-0051 — A notebook is saved by hand or by each run

**Date:** 2026-11-02
**Status:** Accepted (maintainer's decision; built in the view). History: Accepted (maintainer's decision; not built)
**Implementation (2026-12-10):** built: a run saves first (`views/notebook/useRuns.ts`, `saveForRun` before `notebook.run`) and a run's outputs are saved when it ends (`saveOutputs`). The earlier line said "none yet"; the Context sentence that a cell runs without saving describes the view before this record.
**Supersedes:** —
**Related:** [ADR-0013](0013-desktop-workbench.md) (decision 10); [ADR-0044](0044-local-python-kernel-for-the-notebook.md) (a run never writes the file); [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md) (a run is tied to what it ran)

## Context

`notebook.run` names a cell by id or index and the server runs that cell's source as stored in the file. The view
lets a person edit a cell and run it without saving, so the code that runs is not the code on screen, and the
output is then attached to source that did not produce it. Asked how a notebook is saved, the maintainer answered:
by hand, or with each run.

## Decision

1. **A person saves by hand** whenever they want.
2. **Each run saves first.** Running a cell writes the notebook, as the person sees it, through the same
   revision-checked save; then the saved cell runs. What runs is always what is on disk and on screen.
3. **A run that cannot save does not run.** If the file changed outside the app since it was read, the conflict
   card appears and nothing runs until the person resolves it.
4. **A run's outputs are saved when it ends.** When the run finishes (ok, error or cancelled), the view saves the
   notebook again, revision-checked, with that cell's new outputs. A conflict at that moment shows the conflict
   card; the outputs stay on screen and are not lost.
5. ADR-0044's rule stands: the **kernel and the server's run** never write the file. Both saves are the view's,
   through `notebook.save`, as a consequence of the person pressing Run.

## Open

- The visible control for saving by hand: `notebook.html` draws no Save button and no unsaved mark. Until the
  maintainer approves a mockup for it, the view must not draw one ([the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification)).
