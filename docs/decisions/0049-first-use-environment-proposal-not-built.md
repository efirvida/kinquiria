# ADR-0049 — The first-use environment proposal is drawn and not built

**Date:** 2026-11-02
**Status:** Proposed (mockup only; nothing in the app builds these elements yet)
**Implementation:** `docs/design/mockups/notebook-first-use.html` (a state of `notebook.html`) and its page-only rules in `docs/design/mockups/notebook.css` (scoped to `.first-env`). Parity rows in `tests/ui/parity-allowlist.json` are **pending**: the app build fails on this branch for unrelated work in progress (78 errors in `views/library/*`), so the parity gate cannot run.
**Supersedes:** —
**Related:** [ADR-0048](0048-person-creates-the-environment-on-first-use.md) (the person creates the environment on first use, from packages they choose; licensing); [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md) (the same rule for unbuilt notebook elements); [ADR-0042](0042-execution-environment-and-isolation-provenance.md) (environment-only posture); `AGENTS.md` §1 (nothing invented, nothing omitted).

## Context

ADR-0048 decides that the person creates the notebook's environment when they first need it, choosing the
packages. No mockup drew that moment: `environments.html` draws a creation dialog asked for by a notebook, but
it names pixi, the packages come from the agent, and it does not sit in the notebook tab. `start.html` and
`welcome.html` draw an automatic base environment on first run, which ADR-0048 rejects. The owner asked for a
page of the first-use proposal, created if none existed.

## Decision

`notebook-first-use.html` is `notebook.html` in the state of a notebook with no environment:

- The kernel card says **No environment** and **Environment only, no OS sandbox**. Interrupt and Restart are
  unavailable, with the reason in words.
- The status bar says **no kernel**, **no environment**, **Python not available**, **Environment only**.
- Above the cells, a proposal: a name for the environment, a checklist of packages from conda-forge (the
  kernel package is required; the others are the person's choice), a search field for more packages, a
  default-environment choice, the sizes, and **Not now** / **Create environment**.
- The cells stay, and every Run control in them is unavailable with the reason.

Every element the app does not build yet is drawn present, `aria-disabled`, with its reason in the `title`.
Named by accessible name:

| Region | Element (accessible name) | State drawn |
| --- | --- | --- |
| Kernel card | Interrupt, Restart | Unavailable: no environment |
| Notebook toolbar | Run all | Unavailable: no environment |
| Each code cell | Run cell | Unavailable: no environment |
| Proposal | Environment name (input, value `fatigue-fe`) | Unavailable: naming an environment is not built |
| Proposal | Packages to install: ipykernel (checked, required, unavailable) | Unavailable |
| Proposal | Packages to install: python 3.12, pandas 2.3, matplotlib 3.10, numpy 2.1, scipy 1.14 (checkboxes) | Unavailable: choosing packages is not built |
| Proposal | Add a package from conda-forge (search) | Unavailable: searching conda-forge is not built |
| Proposal | Make this the default environment for this project (checkbox) | Unavailable: choosing the default is not built |
| Proposal | Not now | Unavailable: the proposal is not built |
| Proposal | Create environment | Unavailable: creating an environment is not built |

The sizes (about 180 MB download, about 620 MB on disk) and the cells' outputs and environment chips are
**sample values**. The cells come from `notebook.html` and describe runs made before this notebook had an
environment of its own; the page says so in its note.

## Alternatives considered

- **Reuse the dialog in `environments.html`.** Rejected: it names pixi, the agent picks the packages, and it is
  not in the notebook tab. Reusing it would carry those choices into a screen ADR-0048 changes.
- **Empty the cells, so the state reads as a fresh notebook.** Rejected for this page: it would remove the
  notebook's content from the mockup. A cleaner empty-cell state is an owner decision (see Consequences).
- **Enable the controls that look finished.** Rejected by `AGENTS.md` §1: a control without a method is drawn
  unavailable, not live.

## Consequences

### Positive

The first-use moment has a page the owner can judge against ADR-0048: one proposal, the person's packages,
conda, a default, and nothing installed until they confirm.

### Negative and open

- **Conflicts the owner must decide, not this record:**
  1. ~~`environments.html` names pixi; ADR-0048 and this page name conda.~~ **Resolved:** pixi (ADR-0048, amendment). This page's copy now says pixi.
  2. `start.html` and `welcome.html` draw an **automatic base environment** on first run. **Implied resolved:** the owner's opening rule (ADR-0050) has no environment created by the app, only a create-environment screen. This still needs the owner's explicit confirmation.
  3. `identity.md` describes the same base environment on first run. It needs the same decision.
- The cells' outputs and environment chips describe runs the page does not explain beyond its note. A cleaner
  state is the owner's call.
- The page is not checked against the app: the parity gate cannot run until the build is green.
- The sizes, package versions and sample outputs are illustrative, not measurements.
