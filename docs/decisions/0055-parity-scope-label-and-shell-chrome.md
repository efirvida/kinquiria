# ADR-0055 — Parity: controls that depend on the data or on a running import (and where the shell chrome is documented)

**Date:** 2026-11-02
**Status:** Accepted for the two documented differences below (they follow decisions the maintainer already took: ADR-0031, and that the application is right when a finished import shows Resume and Cancel disabled). It adds no behaviour.
**Implementation:** `packages/workbench-app/src/renderer/views/library/Bibliometrics.tsx` (`RankDisclosure`) and `packages/workbench-app/src/renderer/views/library/FolderImport.tsx` (the Progress stage). The differences are listed in `tests/ui/parity-allowlist.json`.
**Related:** [ADR-0031](0031-bibliometrics-live-data.md) (what the live dashboard replaces); [ADR-0013](0013-desktop-workbench.md) decision 19 (folder import); [ADR-0054](0054-vocabulary-map-labels-and-order.md) (scope label, also on Keywords).

## Context

The mockups are static pages. Two of them draw, in one page, states an application is never in at the same time, or
states that need more data than the parity project holds. The structural parity gate reports those as missing items.

## Decision

1. **"Show all" under a ranking is drawn only when the ranking holds more than ten rows (Bibliometrics).**
   `library-bibliometrics.html` draws the button under Sources & venues, Keyword themes, Most-cited works, Document
   types, Productive authors and Institutions, because its sample holds 214 works. The app draws it under a ranking
   when that ranking has more than ten rows (`RankDisclosure`), and the parity project holds fewer works. The control
   exists in the app and is not omitted; the gate lists it as missing, and the ordering of the page around it differs
   for the same reason. Document types is the one ranking that can never show it: there are eight document kinds
   (Journal article, Preprint, Book, Book chapter, Dataset, Software, Other, Unknown).
2. **The running pair Resume and Cancel is drawn only while an import runs (Folder import).** `folder-import.html`
   draws the Progress stage of an import that is running (File 18 of 52, Resume disabled, Cancel enabled) and, under
   *When the import is finished*, the same two buttons disabled. The app draws the first pair while the task runs and
   the second pair after it, never both, because an import cannot be running and finished. The maintainer decided
   that the app is right once the import is done. The gate runs the finished state, so the running pair (Cancel
   enabled, one more disabled Resume) is a missing item, and the order of the stage differs with it.

3. **Shell chrome that the mockup pages omit is already documented.** The two panel splitters, the *Hide dock* button
   and the status bar's *No kernel* and *No environment* items are listed per screen in the allowlist with
   [identity.md](../design/identity.md#workbench-layout) (Workbench layout: resizable panels; kernel and environment
   state in the status bar) and [ADR-0013](0013-desktop-workbench.md) decision 24. The scope label "All in the path"
   is in ADR-0054 decision 3. This record adds no rule for them.

4. **The status bar's Tasks item is a disabled button in every view (Agent).** `agent.html` loads `notify.js` and has no
   `.main`, so the script draws the Tasks item there as a link to `notifications.html`; the other pages get a button.
   The app has no notifications view, so a link would invent a route: the item stays the disabled "N running" button it
   is in every view. The allowlist names, for the `agent` screen, the link "<status item>" (missing) and the disabled
   Tasks button (extra).

## Options considered

- **Seed the parity project with more than ten venues, keywords, authors and institutions, and with dated provider
  snapshots:** closes decision 1 for five of the six rankings but not for Document types. Not done here; it can be done
  without changing the application.
- **Draw the running pair always, disabled when no import runs:** the mockup's enabled Cancel would still be missing,
  and a Cancel that is visible and enabled with nothing to cancel is wrong.

## Consequences

- Positive: both differences are explained by the data or the state, not by a missing control.
- Negative: the gate lists them (`bibliometrics`: "Show all" and the order around it; `folder import`: Cancel, Resume
  and the order of the stage), so a person comparing the screens sees them.
- Reconsider when the parity project is seeded with a library large enough for the rankings, or when the mockup draws
  the Progress stage once for each state.
