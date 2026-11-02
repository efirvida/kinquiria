# ADR-0050 — What the notebook opens with, and what a person sees without an environment

**Date:** 2026-11-02
**Status:** Accepted (owner's decision; mockup and build not started for the screen itself)
**Implementation:** none yet. The notebook view and the environment screen are not built.
**Supersedes:** —
**Related:** [ADR-0048](0048-person-creates-the-environment-on-first-use.md) (the person creates the environment, with pixi); [ADR-0049](0049-first-use-environment-proposal-not-built.md) (the first-use proposal drawn in `notebook-first-use.html`); `AGENTS.md` §1.

## Decision

1. **Opening the app with a notebook.** The notebook the person was last working on opens by default.
2. **No last notebook, but an environment exists.** A blank notebook opens.
3. **No environment.** The person sees the create-environment screen (the proposal of ADR-0049). Nothing else opens
   until an environment exists.

## What this implies

- The app does not create an environment on its own. The base environment that `start.html` and `welcome.html`
  draw on first run does not follow from this decision; the rule above implies that it is not created, but the
  owner has not yet confirmed that for those two screens, and they are not changed here.
- The rule is the same on every operating system, because it depends only on whether an environment exists and
  on the last notebook the person worked on.
- "Last worked on" is per project. Its storage is not decided here.

## Open

- The screens `start.html` and `welcome.html` still draw an automatic base environment. Changing them is the owner's
  call, and per `AGENTS.md` §1 the mockups change only when the owner asks.
- Storage of the "last notebook" is not decided.
