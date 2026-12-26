# ADR-0041 — Vocabulary views and the map route: what the Keywords migration state draws

**Date:** 2026-11-01
**Status:** Accepted (three decisions of the maintainer: the vocabulary map is a row and a route of its own, 2026-10-31; one side panel with one meaning for its numbers; and no keyword list or number while the vocabulary is being moved)
**Implementation:** built. The migration gate and the count rule are in `packages/workbench-app/src/renderer/views/library/LibraryShell.tsx` (`keywordsHeld`), the side panel's Vocabulary section in `LibrarySwitcher.tsx`, and the status item in `LibraryShell.tsx`. The parity pair `vocabulary migration` passes in light and dark with the entries below in `tests/ui/parity-allowlist.json`.
**Related:** [ADR-0013](0013-desktop-workbench.md) decision 25 (the side panel, amended 2026-10-31); [identity.md](../design/identity.md) (*Side panel counts*, *Workbench layout*); [ADR-0038](0038-vocabulary-belongs-to-the-library-projects-select.md) (the vocabulary belongs to the library); [ADR-0040](0040-taxonomy-has-no-versions-only-a-change-log.md)

## Context

[`vocabulary-migration.html`](../design/mockups/vocabulary-migration.html) was drawn before three maintainer decisions, and it still shows what they removed:

- It draws a **Keywords | Map** view tab strip above the banner. The maintainer made the vocabulary map its own side-panel row and route, so the tab strip was removed from `keywords.html`.
- It shows a keyword count on the Keywords side-panel row and in the status bar. The maintainer's rule is that a row's number counts what the row opens (identity.md, *Side panel counts*), and that while the project's legacy vocabulary is being moved, the Keywords screen draws no keyword list and no number.
- It draws no Tasks item and no Sandboxed indicator in its status bar, which every other page draws. identity.md makes the sandbox state part of the status bar, and ADR-0013 decision 16 gives background tasks their own item.

The mockups change only when the maintainer asks ([the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification)), so the app follows the decisions and the remaining differences are written down here, one decision per item.

## Decision

1. **The Keywords screen has no view tab strip, in any state.** The vocabulary map is its own row and route (ADR-0013 decision 25, amended 2026-10-31), so the *Keyword views* tab list with its *Keywords* and *Map* tabs is not drawn. This applies to the migration state too. Allowed differences from `vocabulary-migration.html`: the tab list *Keyword views* and its two tabs.

2. **No keyword number is drawn while no keyword list is on screen.** While the project holds legacy project vocabulary, and while the plan that moves it is pending or running, the Keywords row of the side panel shows no count, and the status bar item reads *Keywords* with no number (identity.md, *Side panel counts*: nothing is shown when a count is unknown). Allowed difference from `vocabulary-migration.html`: the count on the Keywords side-panel row. The status-bar text is the same difference, but the parity comparator reads status items by role, icon and place and not by text, so it cannot see that text. It is recorded here and not in the allowlist, because an allowance the gate cannot match is reported as stale and fails the pair.

3. **The status bar is the shared one.** The migration state draws the same status bar as every other page, with the Tasks item and the Sandboxed indicator (identity.md, *Workbench layout*; ADR-0013 decisions 13 and 16). The mockup omits them. Allowed differences from `vocabulary-migration.html`: the Tasks status item and the Sandboxed status item.

No mockup is edited. The three decisions above describe what the app draws, and the mockup stays as it is until the maintainer asks for it to be updated.

## Rejected alternatives

- **Edit `vocabulary-migration.html` to match the app.** Forbidden: a mockup changes only when the maintainer asks ([the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification)).
- **Draw the tab strip and the counts, so the pair passes without entries.** Contradicts the three decisions named under Status.
- **Record these differences in ADR-0013.** Its decision 25 is the side-panel record. These differences belong to one screen's migration state, and each allowlist entry must cite the decision that justifies exactly that item, so they get their own anchored decisions here.

## Consequences

- **Positive:** the parity pair passes in both themes, and every remaining item has a named maintainer decision behind it.
- **Negative:** `vocabulary-migration.html` stays stale until the maintainer asks for it to change. The status-bar count text is a real difference the gate does not measure, and no test asserts it either, so only this record states it.
- **Reconsider when:** the maintainer asks for `vocabulary-migration.html` to be updated (then remove the matching allowlist entries), or the comparator starts to compare status-bar text.
