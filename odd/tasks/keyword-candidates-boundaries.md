# Keyword candidates: n-grams must not cross field boundaries
Objective: a candidate phrase never spans the end of one field and the start of the next. Found by running the extractor on a real two-work library: it proposed "elliptic problem mesh", made of the last words of a title and the first declared keyword.
Branch: `fix/library-keyword-candidate-boundaries` (checked out in this worktree, installed offline). Package: `packages/library`.

## Specs
- **S1** In `packages/library/src/keyword-candidates.ts`, tokenize each field separately and build n-grams only inside one segment. Segments: the title; the abstract split at sentence ends (`.`, `!`, `?`, `;` followed by whitespace or end); each declared keyword on its own. A phrase also never spans a sentence end inside the title or abstract.
- **S2** Counting is unchanged otherwise: document frequency counts a document once per phrase however many segments contain it; term frequency counts occurrences across segments; scoring, length bonus, subsumption, `declared` and ordering are as before, so existing tests keep passing except where a test relied on a phrase that crossed a boundary (change that test and say so in the Log).

## Tasks
- **T1** | S1-S2 | test-first | add tests to `packages/library/src/keyword-candidates.test.ts` first and observe them FAIL: a title ending in "elliptic problems" with a declared keyword "mesh" must not produce any phrase containing both "problem" and "mesh" adjacent; two declared keywords "finite element" and "method" must not produce "finite element method" from them (it must appear only if a title or abstract contains it); a sentence end in an abstract blocks a phrase ("converges. Mesh" does not give "converges mesh").
- **T2** | S1-S2 | implement until green.
- **T3** | docs | append a Log to this file: RED line, GREEN counts.

## Rules
Do NOT commit and do NOT push (the parent verifies and commits); no network; no new dependency. From this worktree root: `cd packages/library && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js | grep -E "^# (pass|fail)"` (library is 330 passing) and `node_modules/.bin/biome check .` must report exactly 4 warnings and 2 infos, no errors.

## Log
- T1 / S1-S2 RED: library test run after adding five tests, before implementation: `# pass 331`, `# fail 4` (boundary regressions fail; cross-segment counting preservation passes).
- T2 / S1-S2 GREEN: `# pass 335`, `# fail 0`. Title and abstract sentence segments and individual declared keywords now generate n-grams independently; scoring and counting remain unchanged. No existing tests needed changes.
- T3: recorded RED and GREEN counts here. Biome initially found formatting in the new tests; corrected it without changing behavior.
- **Parent review**: library 335/335 and lint (4 warnings and 2 infos) repeated by the parent. Same two-work corpus before and after: before, the output contained "elliptic problem mesh", "mesh refinement mesh", "problem mesh fem", "mesh fem", "problem mesh", "refinement mesh"; after, none of them, and the sensible phrases ("adaptive mesh refinement", "error estimator", "elliptic problem") remain.
