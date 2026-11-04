# What Jupyter users ask for and do not have (2026-11-04)

Read-only research over public issues of `jupyterlab/jupyterlab`, `jupyter/notebook` and `jupyterlab-git`, and the 2026 Jupyter user survey, to find notebook UX that users want and that our notebook could give them. Companion of [`jupyterlab-notebook-ux-inventory.md`](jupyterlab-notebook-ux-inventory.md) (what JupyterLab already does, so we take nothing away).

Reaction counts are given only where the issue showed them; most were not visible, so the order is by usefulness to Kinquiria, not by votes. "Visual" means the item needs an element our mockups do not draw, so it needs an owner mockup (CLAUDE.md rule 1) before it is built.

## Ranked

| # | Issue | State | Need | Usefulness for us | Visual? |
|---|---|---|---|---|---|
| 1 | [jupyterlab #405](https://github.com/jupyterlab/jupyterlab/issues/405) | open | See whether an output still matches the current source | **High**: stale-output marking is per-run provenance | Yes (a cell state) |
| 2 | [jupyterlab #7825](https://github.com/jupyterlab/jupyterlab/issues/7825) (👍 51) | open | Cancel one queued cell without interrupting the kernel | **High**: the agent queues runs; ADR-0053 covers only Interrupt | Behaviour; queue state needs a mockup |
| 3 | [jupyterlab #9887](https://github.com/jupyterlab/jupyterlab/issues/9887) | open | See what changed between checkpoints (survey's top pain) | **High**: we store the source of each run | Yes |
| 4 | [jupyterlab #10448](https://github.com/jupyterlab/jupyterlab/issues/10448) | open | Comment on a cell and resolve later (survey's clearest gap) | **High**: notes on cells exist (ADR-0062/0063) | Yes |
| 5 | [jupyterlab #5213](https://github.com/jupyterlab/jupyterlab/issues/5213) | open | "Linear mode": top-to-bottom execution | **High**: reproducibility | Setting; needs Settings mockup |
| 6 | [notebook #7317](https://github.com/jupyter/notebook/issues/7317) | open | No scrolling or collapsing the person did not ask for | **High**: an agent that edits or runs cells must not move the view | Behaviour (default) |
| 7 | [jupyterlab #3320](https://github.com/jupyterlab/jupyterlab/issues/3320) | completed | Execution time per cell | **High**: we measure wall/CPU (ADR-0044) | Run strip, mockup |
| 8 | [jupyterlab #18905](https://github.com/jupyterlab/jupyterlab/issues/18905) | open | Undo deleting a cell without losing or mixing outputs | **Medium-high**: undo must keep the cell's run record | Behaviour |
| 9 | [jupyterlab #2917](https://github.com/jupyterlab/jupyterlab/issues/2917) | open | Run a tagged subset | **Medium-high** | Tag UI, mockup |
| 10 | [jupyterlab #16610](https://github.com/jupyterlab/jupyterlab/issues/16610) | completed | Confirm the cell delete button | **Medium**: a cell with kept outputs or notes is costly to lose | Behaviour / dialog |
| 11 | [jupyterlab #15966](https://github.com/jupyterlab/jupyterlab/issues/15966) | open | Find in outputs; never replace inside them | **Medium**: outputs are the record | Behaviour |
| 12 | [jupyterlab #8439](https://github.com/jupyterlab/jupyterlab/issues/8439) | completed | Progress while a cell runs | **Medium** (ADR-0053 jobs) | Yes |
| 13 | [jupyterlab #4012](https://github.com/jupyterlab/jupyterlab/issues/4012) | open | Kernel memory use | **Medium**: peak RSS is measured per cell | Yes |
| 14 | [jupyterlab #19249](https://github.com/jupyterlab/jupyterlab/issues/19249) | open | Environment drift between kernel and what ran | **Medium**: our lock digest can show it | Yes if shown |
| 15 | [notebook #7003](https://github.com/jupyter/notebook/issues/7003) | open | Collapse output once per execution, not every update | **Medium** | Behaviour |
| 16 | [jupyterlab #12000](https://github.com/jupyterlab/jupyterlab/issues/12000) | open | Follow the running cell | **Medium**; conflicts with #6, owner picks the default | Setting |
| 17 | [jupyterlab #11760](https://github.com/jupyterlab/jupyterlab/issues/11760) | open | Scroll long outputs without expanding them | Medium-low | Yes |
| 18 | [notebook #7020](https://github.com/jupyter/notebook/issues/7020) | open | Collapse output completely | Low-medium: every collapse state stays reachable | Behaviour |
| 19 | [jupyterlab #4765](https://github.com/jupyterlab/jupyterlab/issues/4765) | open | `D D` deletes too easily | Low-medium: keep deletion undoable | Behaviour |
| 20 | [notebook #6976](https://github.com/jupyter/notebook/issues/6976) | unverified | Kernel state visible in the tab | Medium | Yes |

Already built by us: a variables inspector ([jupyterlab #13497](https://github.com/jupyterlab/jupyterlab/issues/13497), [#443](https://github.com/jupyterlab/jupyterlab/issues/443), open since 2016) is ADR-0062's Variables tab, read-only and bounded, which avoids the slowdowns users report in the third-party inspector.

## What users say Notebook 7 lost from the classic notebook

- Menus differ from v6 ([notebook #6398](https://github.com/jupyter/notebook/issues/6398), unverified).
- Shortcut parity and regressions: Shift+Right selection, the undo buffer, Cmd-F to the browser's find ([#7041](https://github.com/jupyter/notebook/issues/7041), [Discussion #6591](https://github.com/jupyter/notebook/discussions/6591)).
- Outputs fully expanded by default; auto-scroll toggle ([#6443](https://github.com/jupyter/notebook/issues/6443), [PR #7511](https://github.com/jupyter/notebook/pull/7511)).
- Kernel state in the tab ([#6976](https://github.com/jupyter/notebook/issues/6976)).

## How this feeds the work

Behaviour-only items (6, 8, 10, 11, 15, 18, 19) join the K list of the inventory and are built without a new mockup. The rest (1–5, 7, 9, 12–14, 16, 17, 20) need an owner mockup page first; 1, 2, 3 and 4 are the closest to what Kinquiria already records and are proposed first. Items 6 and 16 conflict and need one owner choice of default.

Sources: the issues linked above; [2026 Jupyter user survey results](https://blog.jupyter.org/posts/2026/what-you-told-us-results-from-the-2026-jupyter-user/). Not verified: most reaction counts, the state of #6398, #6443, #6976, #7041, #14252, and the full "Feature Parity" list.
