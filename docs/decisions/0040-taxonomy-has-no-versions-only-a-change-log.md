# ADR-0040 — A taxonomy has no versions, only a change log

**Date:** 2026-10-31
**Status:** Accepted (the maintainer's decision, 2026-10-31: "el control de versiones de las taxonomias … no esta bien porque [el nuevo tema] es la v1 de la nueva taxonomia … vamos a eliminarlo, solo mantener el log de cada taxonomia como fue modificada"; and the maintainer chose to drop the `unstable` state)
**Supersedes:** the version part of [ADR-0030](0030-one-notes-space-tagged-by-vocabulary-and-free-tags.md) decision 10 ("a version is a full snapshot of the theme tree; editing a theme writes a new version") and the `unstable` assignment state
**Amends:** [ADR-0038](0038-vocabulary-belongs-to-the-library-projects-select.md) decision 1 ("its themes and their versions"), [ADR-0013](0013-desktop-workbench.md) decision 9 ("versioned themes … unstable"), [ADR-0039](0039-derived-sqlite-index-for-vocabulary-and-project-keywords.md) decision 2 ("themes (current taxonomy version)"), [ADR-0017](0017-open-problems-and-their-resolutions.md) ("bound to a taxonomy version (#174)")
**Related:** [ADR-0011](0011-authors-institutions-and-keywords.md) (review queue, only a person accepts)

## Context

The Taxonomy view showed a version select (v3 · current, v2, v1), a diff between two versions, an "approved by" line, and an `unstable` state for assignments made under an older version, with a banner asking for reassessment. The maintainer pointed out that this does not match how a taxonomy is built: a new theme is not "v4 of the taxonomy", it is the first version of a theme that did not exist, and adding it should not make the rest of the taxonomy look out of date. What the maintainer wants to keep is the record of how the taxonomy was modified.

## Decision

1. **A taxonomy is its current themes.** There is one current set of themes, each with a definition, includes and excludes, plus the reserved routes `none`, `other` and `unclear` (unchanged). There are no numbered versions, no version select and no snapshot to compare.
2. **Every edit appends a change line.** Creating, editing, moving or deleting a theme appends a line to the taxonomy's log: what changed, who, when, the before and after of the fields that changed, and an optional note. Lines are never edited or removed.
3. **The History view shows that log.** The Taxonomy view has a History panel for the whole taxonomy and a History list for the selected theme, newest first (five lines, then "Show all N" / "Show fewer"). The log replaces the version list and the diff.
4. **Assignments have two states: `proposed` and `confirmed`.** `unstable` and `overridden` are removed (maintainer, 2026-10-31: nothing can tell whether a keyword was replaced by another or a new one was added and others removed for some other reason, so "replaced" is not a state). A person who moves a source into another theme confirms it there; the history line records who, when, and the theme it came from, and nothing more is inferred. A person can also add a source to a theme by hand; it is `confirmed`. Nothing is marked when a theme's definition changes, and no banner asks for reassessment. A person can still review any assignment, and a new run can propose again; the rule that only a person confirms (ADR-0011) is unchanged.
5. **Existing files keep being read.** A `taxonomy.jsonl` that holds version lines is read as before; the current themes are those of its latest version, and its older versions are read as history lines. A stored `unstable` mark on an assignment is ignored: the assignment keeps its proposed or confirmed state, and a stored `overridden` is read as `confirmed`. Nothing is rewritten.
6. **The saved keyword map is not marked with a taxonomy version.** The "Vocabulary v3" select and label of the keyword map (`keyword-map.html`) denoted the version of the taxonomy, the only versioned part of the vocabulary. They are removed. A map saved as a canvas is an editable snapshot of the map as drawn; it records no vocabulary version, and editing it never changes the vocabulary.

## Consequences

- Positive: adding a theme is just adding a theme; no state of the library goes stale because a definition moved.
- Positive: less to build and to explain: one set of themes, one log.
- Negative: there is no way to open or restore the taxonomy as it was on an earlier date from the app; the log shows what changed (with before and after), and a person can reverse a change by editing the theme.
- Negative: an assignment made under an old definition is not flagged any more; a person has to notice from the history that the definition changed.
- Neutral: the server's version fields and the `unstable` state are removed by the implementation unit, with the reader of old files kept (decision 5).

## Compliance

Complies with ADR-0002 and ADR-0005 (plain append-only files; old lines are kept and read) and with ADR-0011 (only a person confirms). Supersedes part of ADR-0030 decision 10 and amends ADR-0013, ADR-0017, ADR-0038 and ADR-0039 as stated above.


**Implementation:** `harness/src/vocabulary-taxonomy.ts`; `vocabulary-taxonomy.test.ts` (no version or unstable keys; legacy `overridden` read as confirmed); `views/library/TaxonomyHistory.tsx`. *(2026-12-24)* Decision 6: *Save as a map you can edit…* writes the vocabulary map as a `.canvas` file with the positions seen (`views/library/vocabulary-map-canvas.ts`).
