# ADR-0073 — Analysis: scripts run beside notebooks, with a console, plots and variables

**Date:** 2026-12-23
**Status:** Accepted (2026-12-23: the maintainer approved the proposal, including the name).
**Implementation:** built (scripts, their console, and their runs), and since 2026-12-26 *Run as a job* and the list of jobs (ADR-0053 decision 4). Mockup: [analysis.html](../design/mockups/analysis.html).
**Supersedes:** — (it renames the *Notebooks* place of [ADR-0013](0013-desktop-workbench.md))
**Related:** [ADR-0044](0044-local-python-kernel-for-the-notebook.md), [ADR-0051](0051-a-notebook-is-saved-by-hand-or-by-each-run.md), [ADR-0052](0052-agent-notebook-changes-ask-with-a-remembered-choice.md), [ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md), [ADR-0061](0061-environments-are-made-with-pixi-and-notebooks-run-in-them.md), [ADR-0064](0064-the-notebook-keeps-everything-a-jupyter-user-relies-on.md)

## Context

The maintainer, 2026-12-23: a person may not want a notebook and may want their code directly. There should be an editor and a runner of code, perhaps in the same place as the notebooks under another name such as data analysis, *"algo simple como spyder"*.

No record covered it. Files opens a `.py` as text and cannot run it.

[Spyder's documentation](https://docs.spyder-ide.org/current/panes/editor.html) was read on the same day. What it gives: running a file (F5), a block marked `# %%` (Ctrl+Enter, or Shift+Enter to go on), or the selection or line (F9), all in a console that keeps its variables; a list of variables; a list of plots.

## Decision

1. **One place, *Analysis*, with *Scripts* and *Notebooks*.** It takes the place of *Notebooks* in the rail, so the rail stays at six. Nothing of the notebook changes.
2. **A script is a file of the project.** It opens in the same editor as in Files, saved by hand. Files offers *Open in Analysis*.
3. **Four ways to run,** with Spyder's keys: the file, the block, the block and go on, the selection or line. *Run the file from a clean start* restarts first and asks when variables would be lost. *Arguments and folder…* are kept per file.
4. **A console under the editor.** It shows what ran and what it printed, and takes Python typed by hand. Scripts share one console, as in Spyder; *New console* opens another. A notebook keeps its own.
5. **The same kernel as a notebook:** the project's environment, the same limits, *Stop* and *Restart*. No second way to run code.
6. **One dock tab, *Results*,** with the plots above and the variables below. A plot can be kept or made into a note, as in a notebook.
7. **A run saves first** and does not start if it cannot save. It leaves the same record as a notebook's run.
8. **The agent asks before it edits or runs a script,** with the same card and remembered permissions as a notebook.
9. **Python first.** Other languages follow the notebook's kernels.

## Not in this record

A debugger, a profiler, several files run as one configuration, remote consoles, and editing a variable by hand. They are what makes Spyder large, and can be asked for later.

## Alternatives

- **Run code inside Files.** Rejected: the console, plots and variables would crowd every file.
- **A seventh place in the rail.** Rejected: it would share the environment, the kernel and the results with notebooks.
- **A terminal.** It would not give variables or plots, and the application should not need one.
- **Embed Spyder.** Rejected: it is a separate desktop application with its own interface.

## Consequences

### Positive

The kernel, completion, variables, plots, keeping and permissions of the notebook are reused.

### Negative

- The kernel service is written for a notebook's path and cells; it has to accept a console.
- A shared console can hold variables of an earlier run, so a script can work by accident. *Run the file from a clean start* is the answer, and the record of a run must say whether it was clean.
- Everyone who knows *Notebooks* has to find it under *Analysis*.

## Amendment of 2026-12-27: a script the agent wrote is added and run with one answer

Asked for a number that had to be computed, three models did the same: they suggested a script and stopped. The person had to accept the file and then write "go on". `run_script` now also takes a new script that the agent suggested and that still waits. The question is *Add interval.py and run it?*, it shows the whole code, and allowing accepts the suggestion, with its history and its author, and runs the file. Denying leaves the suggestion waiting. An earlier *Don't ask again to run scripts* does not cover it, because nobody has seen that file yet.

## Amendment of 2026-12-30: a script or a notebook is renamed where it is listed

Found by following the application from an empty project: a notebook made from a table was called *Untitled*, and Analysis had no way to give it a name. In JupyterLab, VS Code and Spyder a file is renamed in the list where it is ([ADR-0109](0109-what-a-person-already-knows-is-not-changed.md)).

- **The row of a script or a notebook has a menu,** by the right button: *Rename…* (F2) and *Show in Files*. The name is typed in the row, with the field of Files. The rest of what is done with a file stays in Files.
- **What is open goes on.** The tab, the text that is not saved, the results on screen and the kernel with its variables stay with the document, also when it is renamed in Files. While a cell of a notebook runs, the notebook keeps its name.
- **What is made from a table has the name of the table:** `coupons.csv` gives `coupons.ipynb` or `coupons.py`, and `coupons-2` when that is taken. With no table it is still *Untitled*.
- **What another place asks Files to open is shown in the tree,** with its folders open.
