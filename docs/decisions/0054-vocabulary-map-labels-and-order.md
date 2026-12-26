# ADR-0054 — Vocabulary map: legend colours by top-level theme, connection names in id order, "All in the path" (also on Keywords)

**Date:** 2026-11-02
**Status:** Accepted (maintainer's direction, 2026-11-02, as direction; decisions 2 and 3 are documented differences between the app and `vocabulary-map.html`)
**Implementation:** `packages/workbench-app/src/renderer/views/library/VocabularyMap.tsx` (legend, scope buttons, connection names) and `packages/workbench-app/src/renderer/views/library/vocabulary-map.ts` (`themeGroups`, connection ordering). Mockup change of decision 1: `docs/design/mockups/vocabulary-map.js`, `vocabulary-map.html`, `vocabulary-map.css`.
**Related:** [ADR-0040](0040-taxonomy-has-no-versions-only-a-change-log.md) (themes and their Includes); [ADR-0013](0013-desktop-workbench.md) (decision 18: live counts of the library path).

## Context

The parity gate for `vocabulary-map.html` left three groups of differences. The first was a defect of the mockup: its
legend and node colours named four themes (Joints, Fatigue, Modelling, Testing) that its own fixture
(`VocabularyFixture.themes`) does not contain. The other two are choices of the app.

## Decision

1. **Legend and colours follow the top-level themes (mockup change).** The legend's "Colour: top-level theme" entries
   and the node colours are the fixture's themes with no parent, in the taxonomy's order: Fatigue models, Loading and
   spectra, Environment and ageing, Validation and test methods, Wind turbines, then "No theme". A keyword takes the
   colour of the top-level theme that includes it, directly or through a subtheme; a keyword no theme includes is
   grey ("No theme"). Each entry shows the number of keywords that carry its colour. Colour *n* is
   `var(--series-N)` with N = (index % 8) + 1, as in the app. The theme hubs and the "Theme: X, N keywords in view"
   buttons already came from the fixture and are unchanged.
2. **Connection names are in alphabetical order of id (app, kept).** The app names a co-occurrence connection by its
   two keywords in alphabetical order of their ids (for example "FEM and cohesive zone model"); the mockup's
   hand-written pairs use another order (for example "cohesive zone model and FEM"). The app's name is one rule, the
   same wherever the connection is named, so it does not depend on which keyword was selected first. Every
   connection the mockup lists under the other order is therefore a missing item (the mockup's wording) and an extra
   item (the app's wording) of the parity gate. The connections also come in the app's order in the keyboard group
   "Themes and connections", so that group's ordering differs from the mockup's too.
3. **Scope label with several libraries: "All in the path" (app, kept).** The first scope button of "Show keywords from"
   reads "All in <library> #" in the mockup. When the library path holds more than one library the app cannot name
   one, so it says "All in the path #". With exactly one library in the path the app names it, as the mockup does.
   The same rule holds on **Keywords** (`keywords.html`): the scope button and the name of the table, which the mockup
   writes "Keywords in <library>" and the app writes from the scope label ("Keywords in All libraries in the path"),
   differ only while the library path holds several libraries, which the parity project's path does. The open tab
   already agrees with the mockup.

## Consequences

- Positive: the legend can no longer disagree with the taxonomy; the connection name is predictable; the scope button
  never names the wrong library.
- Negative: the parity gate lists these differences in `tests/ui/parity-allowlist.json` (citing decisions 2 and 3); a
  person comparing the mockup with the app sees the other order and "the path".
- Reconsider when the app can name the first of several libraries, or when the maintainer wants connection names in the
  order the person selected them.
