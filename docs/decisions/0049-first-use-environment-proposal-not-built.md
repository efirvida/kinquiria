# ADR-0049 — The first-use environment proposal is drawn and not built

**Date:** 2026-11-02
**Status:** Accepted (2026-11-25, the maintainer asked to close the notebook ADRs; built and verified). History: Proposed, amended (2026-11-24: built by ADR-0061; was: mockup only, nothing in the app builds these elements yet)
**Implementation:** `docs/design/mockups/notebook-first-use.html` (a state of `notebook.html`) and its page-only rules in `docs/design/mockups/notebook.css` (scoped to `.first-env`). Parity rows in `tests/ui/parity-allowlist.json` are **pending**: the app build fails on this branch for unrelated work in progress (78 errors in `views/library/*`), so the parity gate cannot run.
**Supersedes:** —
**Related:** [ADR-0048](0048-person-creates-the-environment-on-first-use.md) (the person creates the environment on first use, from packages they choose; licensing); [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md) (the same rule for unbuilt notebook elements); [ADR-0042](0042-execution-environment-and-isolation-provenance.md) (environment-only posture); [the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification) (nothing invented, nothing omitted).

## Context

ADR-0048 decides that the person creates the notebook's environment when they first need it, choosing the
packages. No mockup drew that moment: `environments.html` draws a creation dialog asked for by a notebook, but
it names pixi, the packages come from the agent, and it does not sit in the notebook tab. `start.html` and
`welcome.html` draw an automatic base environment on first run, which ADR-0048 rejects. The maintainer asked for a
page of the first-use proposal, created if none existed.

## Decision

`notebook-first-use.html` is the create-environment screen (ADR-0050): when there is no environment, the app shows this screen instead of a notebook. The kernel card and status bar say what is missing:

- The kernel card says **No environment** and **Environment only, no OS sandbox**. Interrupt and Restart are
  unavailable, with the reason in words.
- The status bar says **no kernel**, **no environment**, **Python not available**, **Environment only**.
- The screen is the proposal: a name for the environment, a checklist of packages from conda-forge (the
  kernel package is required; the others are the person's choice), a search field for more packages, a
  default-environment choice, the sizes, and **Not now** / **Create environment**.

Every element the app does not build yet is drawn present, `aria-disabled`, with its reason in the `title`.
Named by accessible name:

| Region | Element (accessible name) | State drawn |
| --- | --- | --- |
| Kernel card | Interrupt, Restart | Unavailable: no environment |
| Proposal | Environment name (input, value `fatigue-fe`) | Unavailable: naming an environment is not built |
| Proposal | Packages to install: ipykernel (checked, required, unavailable) | Unavailable |
| Proposal | Packages to install: python 3.12, pandas 2.3, matplotlib 3.10, numpy 2.1, scipy 1.14 (checkboxes) | Unavailable: choosing packages is not built |
| Proposal | Add a package from conda-forge (search) | Unavailable: searching conda-forge is not built |
| Proposal | Make this the default environment for this project (checkbox) | Unavailable: choosing the default is not built |
| Proposal | Not now | Unavailable: the proposal is not built |
| Proposal | Create environment | Unavailable: creating an environment is not built |

The sizes (about 180 MB download, about 620 MB on disk) and the package versions are **sample values**.

## Alternatives considered

- **Reuse the dialog in `environments.html`.** Rejected: it names pixi, the agent picks the packages, and it is
  not in the notebook tab. Reusing it would carry those choices into a screen ADR-0048 changes.
- **Empty the cells, so the state reads as a fresh notebook.** Rejected for this page: it would remove the
  notebook's content from the mockup. A cleaner empty-cell state is a maintainer decision (see Consequences).
- **Enable the controls that look finished.** Rejected by [the rule that a screen follows its mockup](../../ARCHITECTURE.md#the-mockups-are-the-specification): a control without a method is drawn
  unavailable, not live.

## Consequences

### Positive

The first-use moment has a page the maintainer can judge against ADR-0048: one proposal, the person's packages,
conda, a default, and nothing installed until they confirm.

### Negative and open

- **Conflicts the maintainer must decide, not this record:**
  1. ~~`environments.html` names pixi; ADR-0048 and this page name conda.~~ **Resolved:** pixi (ADR-0048, amendment). This page's copy now says pixi.
  2. `start.html` and `welcome.html` draw an **automatic base environment** on first run. **Implied resolved:** the maintainer's opening rule (ADR-0050) has no environment created by the app, only a create-environment screen. This still needs the maintainer's explicit confirmation.
  3. `identity.md` describes the same base environment on first run. It needs the same decision.
- The page is not checked against the app: the parity gate cannot run until the build is green.
- The sizes, package versions and sample outputs are illustrative, not measurements.

## Amendment (2026-11-24): built by ADR-0061

The "not built" statements above are false since [ADR-0061](0061-environments-are-made-with-pixi-and-notebooks-run-in-them.md), which builds this proposal in `packages/workbench-app/src/renderer/views/notebook/FirstEnvironment.tsx` (name, package choice, search, default choice, Not now, Create environment). The table of unavailable elements in the Decision is **obsolete**: those controls are live, and `tests/ui/parity-allowlist.json` lists each as missing (the mockup's disabled one) and extra (the live one), 8 entries on screen `notebook-first-use`. ADR-0061 says it "builds" this record and does not say it supersedes it, so the status is "Proposed, amended", not "Superseded".
