# Bibliometric tables with denominators (ADR-0011 decision 11)
Objective: counts by year, author, keyword, institution and country, and a coauthorship network, over what the library holds, each reporting how many records could not be counted. Derived views; nothing is stored.
Branch: `feat/library-bibliometrics` (checked out in this worktree). Package: `packages/library`. Already installed offline.

## Specs
- **S1** `bibliometrics(state, options?)` in `packages/library/src/bibliometrics.ts`, exported from `index.ts`. `state` is a `CatalogState` (from `loadCatalogState`). `options`: `top` (default 20, cap 100).
- **S2** Every table has the shape `{rows: {key: string, label?: string, count: number}[] (sorted by count desc, then key), counted: number, missing: number, note: string}` where `counted + missing` is the number of units the table is about and `note` says what was not counted and why. A table without its denominator is not produced.
- **S3** Tables: `byYear` (units: sources; year from the earliest version's `issued`; missing = no parsable year), `byAuthor` (units: authorships; key = author id, label = display name; missing = none, but report in the note how many of the counted authors have no ORCID), `byKeyword` (units: sources with at least one keyword; key = normal form from `groupKeywordLabels`; a source counts once per normal form; missing = sources with no keywords), `byInstitution` (units: authorships; key = ROR id when present else the affiliation text; missing = authorships with no affiliation), `byCountry` (units: authorships; key = ISO country; missing = authorships with no country). Affiliation is read from `AuthorshipRecord.affiliations`; a work in the middle of a move is two authorships and counts for each.
- **S4** `coauthorship`: `{edges: {a: string, b: string, weight: number}[] (a < b by id, sorted by weight desc then a, b), authors: number, sourcesWithOneAuthor: number}` where weight = number of sources the two authors share (count a source once even if the pair appears on several versions). Capped at `top` edges. No inference about identity: two author records are two people here.
- **S5** Pure and deterministic. No I/O. Reading a library with no sources gives empty tables with `counted: 0, missing: 0`.

## Tasks
- **T1** | S1-S5 | test-first | write `packages/library/src/bibliometrics.test.ts` first and observe it FAIL. Build `CatalogState` fixtures directly as plain objects (sources, versions, authors, authorships with affiliations, keywordLabels); cases for each table including the missing counts, a source with two versions, an author on two sources, FEM and "Finite Element Method" labels sharing a normal form while "FEM" stays separate, the denominator identity `counted + missing`, `top` and its cap, empty library, determinism under shuffled arrays.
- **T2** | S1-S5 | implement until green.
- **T3** | docs | append a Log section here: RED line, GREEN counts, and what is not done (no Pi tool, no citation counts, no bibliographic coupling).

## Rules
No AI attribution anywhere; Do NOT commit and do NOT push (the parent verifies and commits), no network, no new dependency. Before committing run `node_modules/.bin/biome check .` from this worktree root: exactly 4 warnings and 2 infos, no errors. Tests: `cd packages/library && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js | grep -E "^# (pass|fail)"` (library was 309 passing).

## Log

- T1 RED: `src/bibliometrics.test.ts(3,10): error TS2305: Module '"./index.js"' has no exported member 'bibliometrics'.` The prescribed library command exited 2 before implementation.
- T2 GREEN: packages/library reports `# pass 318` and `# fail 0` (309 existing tests and 9 new bibliometrics tests), covering S1-S5.
- Biome: `Checked 149 files in 647ms. No fixes applied.` Exactly 4 warnings and 2 infos, no errors (exit 0); existing warnings/infos were left unchanged.
- T3: No Pi tool, no citation counts, no bibliographic coupling. No commit or push; the parent verifies and commits.
- Keyword grouping follows `groupKeywordLabels`: "finite-element methods" and "Finite Element Method" share a normal form; "FEM" stays separate. T1's wording naming FEM both as grouped and separate is interpreted according to S3 and the existing normal-form contract, not as synonym expansion.
- Earliest year means the earliest parsable issued date among a source's versions; undated/unparseable versions cannot establish chronological precedence. Coverage is computed before limiting rows. Authors without ORCID are distinct counted author records, not authorship occurrences. Multiple affiliations count each authorship once per distinct institution/country key, while the denominator remains authorships.
- **Parent review**: tests and lint repeated by the parent (library 318/318; lint 4 warnings and 2 infos). Run on a three-work library admitted from an OpenAlex-shaped payload with ORCIDs and affiliations; every count was checked by hand: authorships 5 (Ada 2, Grace 2, Plain Author 1; one author without ORCID), institutions 3 counted and 2 missing, MIT 2 and CERN 1, US 2 and CH 1, one undated work, and the coauthorship pairs; `counted + missing` equals the unit count in each table.
- Interpretation recorded by the worker: the year comes from the earliest parsable `issued` of any version.
