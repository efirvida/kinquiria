# Keyword normal forms (ADR-0011 decisions 1 to 3)
Objective: label variants that differ only in case, hyphenation, spacing or plural share a normal form; nothing is merged beyond that.
Branch: `feat/library-keyword-normal-forms`.

## Specs
- **S1** `normalizeKeyword(label)`: NFKC, lowercase, dashes/underscores/slashes to spaces, punctuation dropped except `+` and `#`, accents kept, conservative singular (`-ies` to `-y`, trailing `s` unless the word ends in `ss`, `us`, `is`, `os`, `ics` or is `series`, `species`, `news`). Empty when nothing is left. `FEM` and `finite element method` stay different: that is a synonym.
- **S2** `groupKeywordLabels(labels)`: group by normal form, keep every declared spelling, deterministic order whatever the input order, empty forms dropped. A derived view; nothing is stored.
- **S3** `findKeywordLabels(labels, query, {expansion, concepts?})`: `none` (same text ignoring case), `normal-form`, or `concepts` (adds labels bound to the same approved `ConceptRecord`). The answer names the expansion used; `concepts` without concepts throws.

## Not done
Vocabulary-backed synonym proposals and the approval queue (ADR-0011 decision 1b, 1c); inference of keywords from abstracts (agent or skill, later); wiring into admission. The singular rule is English-only and imperfect by design; a wrong grouping is visible in `variants` and costs nothing to undo because it is not stored.

## Log
- **RED**, container, with `keywords.ts` and its export removed: `src/keywords.test.ts(5,3): error TS2305: Module './index.js' has no exported member 'findKeywordLabels'` (deviation: observed by removing a finished implementation, not before writing it).
- **GREEN**, container: library 243/243 (231 after the asset store, +12); core 121, ledger 170, compute 13, harness 74, writing 36, cli 19; typecheck clean; lint 4 warnings and 2 infos.
