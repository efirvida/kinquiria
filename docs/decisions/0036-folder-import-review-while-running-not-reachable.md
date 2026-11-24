# ADR-0036 — Folder import: Review while the import runs is not reachable; Resume and Cancel show the real state

**Date:** 2026-10-30
**Status:** Proposed (design only; decided by the owner, 2026-10-30)
**Implementation:** the app shows Progress while an import runs and Review after it ends. The two allowances in `tests/ui/parity-allowlist.json` cite this record.
**Related:** [ADR-0013](0013-desktop-workbench.md); [ADR-0009](0009-named-libraries-with-resolution-path.md); `docs/design/mockups/folder-import.html`

## Context

`folder-import.html` draws the three stages together, as its own text says. Its Progress stage is running ("Running in the background", file 18 of 52) with Resume disabled and Cancel enabled, and the Review stage below it already lists files.

The server (`import.folder.start`, the folder-import task) publishes progress counts while the import runs, but per-file rows only in the result when the import ends. The app therefore cannot draw a Review table for a run that is still going. When the import has ended, Resume is enabled (it runs the import again) and Cancel is disabled (nothing is running). No state of the real app has Review rows, Resume disabled and Cancel enabled at once.

## Decision

1. The app shows Progress while the import runs and Review after it ends.
2. In the frame the mockup draws, the states of two buttons differ: **Resume** (disabled in the mockup, enabled in the app after the import) and **Cancel** (enabled in the mockup, disabled in the app after the import). They show the real state; neither is forced.
3. Those two buttons' states are the only allowed difference. Every other element of the screen follows the mockup.
4. The server is not changed to stream partial rows for this.

## Options considered

- **Stream per-file rows while the import runs:** rejected for now; it is a server change out of scope here.
- **Draw Cancel enabled and Resume disabled after the import:** rejected; it would claim there is something to cancel.

## Consequences

The structural parity gate lists the two buttons in `tests/ui/parity-allowlist.json`, each citing this decision. When the server streams per-file rows, remove both entries and show Review during the run.

## Compliance

No mockup is modified. The allowances name exactly the two elements above.

## Amendment (2026-11-24): decision 2 is superseded by ADR-0055 decision 2

[ADR-0055](0055-parity-scope-label-and-shell-chrome.md) decision 2 now governs the Resume and Cancel pair: it is drawn only while an import runs, the finished state shows the second pair, and the owner decided (L85) that the app is right once the import is done. Its allowances cite ADR-0055 in `tests/ui/parity-allowlist.json`; no entry cites this record any more (0 of them).
