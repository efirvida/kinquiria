# ADR-0075 — A simpler shell, and nothing on screen that does nothing

**Date:** 2026-12-23
**Status:** Accepted (owner, 2026-12-23: the rules of the interface review, and icons without names in the side bar unless the person asks for them)
**Implementation:** the shell (side bar, status bar, *For you*, search with Ctrl+K) is in the application on `work/ux-simplify` since 2026-12-23, with `shell-foryou.spec.ts`. The pages follow one by one: `odd/tasks/ux-app.md`.
**Supersedes:** "drawn in the unavailable state" for what is not built, in [ADR-0033](0033-map-and-notebook-agent-proposals-claims-and-backlinks-not-built.md), [ADR-0034](0034-manuscript-review-comments-claims-and-pdf-preview-not-built.md), [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md) and [ADR-0066](0066-first-version-scope.md) section 2; the Agent, Review and Claim tabs of every dock
**Related:** [the review](../design/ux-review-2026-12-23.md), which gives each decided feature its place; [ADR-0013](0013-desktop-workbench.md); [ADR-0073](0073-analysis-scripts-beside-notebooks.md)

## Context

The records decide 418 features that reach the screen and a third are built. The owner does not want a person to be overwhelmed.

## Decision

1. **What is not built is not drawn in the application.** The mockup draws the finished page. The parity list names each element that is missing and the unit that will build it.
2. **What is built and cannot work now is still drawn, with the reason:** no network, no model, no environment, read-only.
3. **Six places and Settings:** Agent, Files, Library, Notes, Analysis, Claims. Environments opens from Analysis and from Settings.
4. **The side bar shows icons only.** The name is the tooltip and the accessible name. *Settings > Appearance > Side bar* can show the names too.
5. **The dock has *Agent*, *Details* and *Review*,** and at most one tool tab of the view. *Review* appears when there is something to review.
6. **The status bar shows what runs and what is wrong.** An idle kernel, the environment, the encoding and a working sandbox are not shown there.
7. The other rules and limits are those of the review.

## Consequences

- *Positive:* fewer controls on every page, and no control that does nothing.
- *Negative:* an absent function no longer announces itself. The parity list has to be kept, or a feature could be forgotten.
- Every mockup, accessibility baseline and parity entry changes.
