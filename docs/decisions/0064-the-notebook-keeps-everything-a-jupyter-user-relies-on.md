# ADR-0064 — The notebook keeps everything a Jupyter user relies on: Jupyter's keyboard model, and a real ipykernel behind the worker

**Date:** 2026-11-04
**Status:** Proposed (the owner's instruction of 2026-11-04: *"nuestra interfaz no puede alterar la experiencia de usuario de un usuario que ya utiliza estas herramientas; en el mejor de los casos la idea sería mejorarla, no restarle"*, and "do every pending item without asking")
**Implementation:** decision 3 and the server half of 4 built 2026-11-04 on `feat/ipykernel-bridge`: `kernel_worker.py` bridges a real ipykernel through `jupyter_client`; `Kernel.run` streams outputs and takes `RunHooks` (`clear`, `input`); events `notebook.output` (now incremental, `display_id`/`update` for display updates), `notebook.output.clear`, `notebook.input.request`; method `notebook.input`. Decisions 1, 2 and the view half of 4 (live rendering, `input()` field, ANSI, Markdown/LaTeX/SVG) are not built. Evidence: [`docs/research/jupyterlab-notebook-ux-inventory.md`](../research/jupyterlab-notebook-ux-inventory.md) (JupyterLab 4.6.5 / Notebook 7.6.4 driven with Playwright; 36 behaviour gaps, 22 visual gaps, 6 differences by ADR) and [`docs/research/jupyter-ux-requests.md`](../research/jupyter-ux-requests.md) (what Jupyter users ask for and do not have).
**Amends:** [ADR-0044](0044-local-python-kernel-for-the-notebook.md) (the cell host), [ADR-0062](0062-the-notebook-as-a-workplace-dock-variables-completions-notes-and-kept-outputs.md) decision 3 (Tab) and decision 5 (run keys, extended).

## Context

The reference is the JupyterLab 4 notebook, which is also Jupyter Notebook 7's: same cell model, same keyboard, same kernel protocol. Lab and Notebook differ in the shell around the document (panels, file browser), and that shell is ours (the workbench). So the behaviour of the notebook panel is what a Jupyter user brings, and what we must not take away.

The inventory found two kinds of loss:

- **The keyboard model.** Ours has Ctrl/⌘+Enter, Shift+Enter, Enter/Escape on a cell and Ctrl+S. It has no command mode keys (A, B, D D, M, Y, R, X, C, V, Z, Shift+M, arrows/J/K, Shift+arrows, I I, 0 0, Shift+L, Alt+Enter, Ctrl+Shift+↑/↓, …), no multi-cell selection, no undo of cell operations, no merge/split, no raw cells, and Tab leaves a code cell instead of indenting.
- **The kernel.** ADR-0044's cell host is a custom Python worker, not ipykernel: no `%magics`, no `!shell`, no `display()`, no `get_ipython()`, no `input()` (stdin is the null device), no output until the cell ends, ANSI colour stripped, rich MIME outputs limited. A Jupyter user's first `%matplotlib inline`, `%timeit`, `!pip list`, `display(df)` or progress bar fails or looks frozen.

## Decision

1. **Jupyter's keyboard model, whole.** Command mode and edit mode as JupyterLab defines them (Escape/Enter, click), with every notebook default shortcut of JupyterLab 4 (table in the inventory, §3), multi-cell selection, undo/redo of cell operations (shipped no later than one-key delete), the cell clipboard across notebooks, merge and split, cell types including raw, and run variants (run all, above, below, restart and run all). Keys that would act without a visual element are built now; anything that needs a menu, dialog or toolbar the mockups do not draw waits for an owner mockup (CLAUDE.md rule 1).
2. **Tab behaves as in Jupyter** (amends ADR-0062 decision 3): in a code cell it completes when there is something to complete and indents otherwise; Shift+Tab dedents (and later shows the inspector). The keyboard always leaves a cell with Escape, which is Jupyter's own way out, so the keyboard is never trapped.
3. **A real ipykernel behind the cell host** (amends ADR-0044). `kernel_worker.py` stops executing cells itself and becomes a bridge: it starts the environment's ipykernel with `jupyter_client` (a dependency of ipykernel, so it is in every environment that can run cells), sends `execute_request`, relays IOPub messages (stream, display_data, update_display_data, execute_result, error, clear_output) as they arrive, answers `input_request` through the app, and forwards interrupt and restart. What ADR-0044 measures stays measured by the bridge per cell: wall and CPU time and peak memory of the kernel process, the per-stream byte cap with the dropped bytes said, figures kept as files, and the run record of ADR-0043. The node side keeps its protocol; it gains an event for output that arrives while a cell runs and a method to answer `input()`.
4. **Rich outputs** keep Jupyter's MIME order. Plain text, images, ANSI-coloured text, Markdown, LaTeX in Markdown and SVG are rendered; HTML output (a DataFrame's table is already rendered from its HTML by our table parser) is shown as the mockups show tables, and arbitrary HTML/JavaScript output waits for a CSP and sandbox decision.
5. **Nothing a Jupyter user has is removed to make room for what we add.** Provenance, environments, notes, kept artifacts, the agent's confirmations and the Variables tab stay; where JupyterLab and we differ by an ADR (the inventory's X list), the ADR names it.

## Consequences

- The notebook view gains a command layer (modes, selection, history) and the kernel gains a bridge; both are tested against the behaviours observed in JupyterLab (inventory §5) with Playwright journeys.
- `jupyter_client` must be importable in the environment; environments created before this change get it with the kernel package they already require.
- Visual items (V list in the inventory) are proposed to the owner as mockup pages: restart confirmation, `input()` field, cell toolbar, context menu, notebook menus, a queue of cells, stale-output marking, diff between runs.
