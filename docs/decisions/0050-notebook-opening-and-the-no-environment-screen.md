# ADR-0050 — What the notebook opens with, and what a person sees without an environment

**Date:** 2026-11-02
**Status:** Accepted (maintainer's decision; decisions 1 and 3 built, decision 2 given up, see the note)
**Implementation:** decision 3 is built ([ADR-0061](0061-environments-are-made-with-pixi-and-notebooks-run-in-them.md)), and so is decision 1: the notebooks and scripts that were open come back, with the one that was shown. Decision 2 is not: a project without a notebook opens none.
**Note (2026-12-30):** decision 2 is not built and is not wanted as it was written: a project opens in its files, and Analysis is a page with its own beginning ([ADR-0073](0073-analysis-scripts-beside-notebooks.md)), where a notebook is made with one button. Opening one by itself would make a file that nobody asked for.
**Supersedes:** —
**Related:** [ADR-0048](0048-person-creates-the-environment-on-first-use.md) (the person creates the environment, with pixi); [ADR-0049](0049-first-use-environment-proposal-not-built.md) (the first-use proposal drawn in `notebook-first-use.html`); [the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification).

## Decision

1. **Opening the app with a notebook.** The notebook the person was last working on opens by default.
2. **No last notebook, but an environment exists.** A blank notebook opens.
3. **No environment.** The person sees the create-environment screen (the proposal of ADR-0049). Nothing else opens
   until an environment exists.

## What this implies

- The app does not create an environment on its own. The maintainer confirmed that `start.html` and `welcome.html`
  stop drawing a base environment on first run. Instead they say whether pixi, the tool that creates notebook
  environments, is found, and that nothing is downloaded until a notebook asks for its environment.
- The rule is the same on every operating system, because it depends only on whether an environment exists and
  on the last notebook the person worked on.
- "Last worked on" is per project. Its storage is not decided here.

## Open

- Storage of the "last notebook" is not decided.
