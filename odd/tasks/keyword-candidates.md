# Keyword candidates from a corpus (ADR-0011 decision 4, deterministic layer)
Objective: propose the important terms of a set of works, including ones no author declared, without ever creating a label or a concept.
Branch: `feat/library-keyword-candidates` (already checked out). Package: `packages/library`. Idea read (not copied) from the owner's `~/Desktop/dev/sciwriter-ai/src/papermine/kb/keyword_extractor.py`.

## Specs
- **S1** `extractKeywordCandidates(documents, options?)` in a new `packages/library/src/keyword-candidates.ts`, exported from `index.ts`. `documents`: `{id: string; title?: string; abstract?: string; keywords?: readonly string[]}[]`. `options`: `maxCandidates` (default 30, hard cap 200), `minDocuments` (default 1).
- **S2** Candidate phrases are unigrams, bigrams and trigrams of the lowercased tokens of title plus abstract plus declared keywords (use `normalizeKeyword` for the form of each token run; do not reinvent normalization). A phrase is rejected if its FIRST or LAST token is a stopword or a bare number; stopwords inside a phrase are kept ("control of wind" survives as a trigram; phrases are at most three tokens). English stopword list defined in the file.
- **S3** Score = corpus TF-IDF with smoothed idf (`ln((1+N)/(1+df)) + 1`), summed over documents, times a length bonus (bigram 1.25, trigram 1.5). Subsumption: drop a unigram contained in a higher-ranked multi-word phrase whose document frequency is at least as large.
- **S4** Result: `{phrase, score, documents: string[] (ids, sorted), declared: boolean}[]` sorted by score descending then phrase ascending. `declared` is true when the phrase equals the normal form of a keyword some document declared, so declared and inferred terms stay distinguishable (ADR-0011 decision 4). Pure and deterministic: same result for any document order; no I/O; no randomness.
- **S5** Nothing here writes: no `KeywordLabelRecord`, no `ConceptRecord`. The doc comment says the output is a proposal for a person.

## Tasks
- **T1** | S1-S5 | test-first | write `packages/library/src/keyword-candidates.test.ts` first and observe it FAIL (the missing export is enough); cases: stopword edges, internal stopword kept, length bonus ordering, subsumption, `declared` flag, determinism under shuffled input, `maxCandidates` and its cap, `minDocuments`, empty corpus, document with only a title.
- **T2** | S1-S5 | implement until green.
- **T3** | docs | append a Log section to this file with the RED output (one line), the GREEN counts, and what is not done (no query generation, no wiring into tools).

## Rules
Do NOT commit and do NOT push (the parent verifies and commits); no network, no new dependency. Before committing run `node_modules/.bin/biome check .` from the repo root: it must report exactly 4 warnings and 2 infos and no errors. Test on the host: `cd packages/library && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js | grep -E "^# (pass|fail)"` (library was 309 passing). Do not edit files outside `packages/library/src/keyword-candidates*.ts`, `packages/library/src/index.ts` (one export line) and this file.

## Log
- T1 RED: `src/keyword-candidates.test.ts(3,10): error TS2305: Module '"./index.js"' has no exported member 'extractKeywordCandidates'.` (exit 2).
- T2 GREEN: prescribed host build and library tests: `# pass 321`, `# fail 0` (309 existing + 12 new tests). Covers S1-S5, including normalization, TF-IDF, stopword edges, internal stopwords, length bonuses, subsumption, declared/inferred distinction, determinism, limits and empty/title-only documents.
- S2 clarification: retain the three-token limit and use “control of wind” as the internal-stopword example, per the approved decision.
- T3 scope: no query generation, no wiring into tools, no label or concept creation. Changes left uncommitted for parent verification; no push.
- **Parent review**: tests and lint repeated by the parent (library 321/321; lint 4 warnings and 2 infos); run on a three-document corpus: top phrases were "adaptive mesh refinement" and "finite element method", singular/plural unified, identical result with the document order reversed. Known limit by specification: subsumption removes only unigrams, so a bigram inside a ranked trigram still appears.
- A first run stopped to ask because the spec's example had four tokens with a three-token limit (parent's error); resolved by keeping trigrams and using "control of wind".
