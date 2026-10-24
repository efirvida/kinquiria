# Fixes found by the first live run against the real providers (discovery side)
Objective: two defects that only contact with the real services showed.
Branch: `fix`-branch `feat/discovery-live-fixes` (checked out in this worktree, installed offline). Package: `packages/discovery`.
Evidence: a real run asked five key-free providers for `limit: 5` and got: OpenAlex 5, Crossref 5, arXiv 5, **Semantic Scholar 276**, **PubMed `returned: 0`** although its efetch answer held 4 articles. A real, unmodified PubMed efetch answer (one article) is in `packages/discovery/src/pubmed-real.fixture.xml` (public NLM data; its `<!DOCTYPE>` line is part of the real shape).

## Specs
- **S1 PubMed count.** `pubmed().count(body)` in `packages/discovery/src/providers-more.ts` must count `<PubmedArticle>` elements of an efetch answer (the real fixture has 1) and still return `undefined` for a body that is not a `PubmedArticleSet`. It currently still reads esummary's `result.uids` (an earlier edit missed it). A discovery test must assert the `returned` figure of a whole `runDiscovery` over a recorded esearch plus the real efetch fixture, not only the payload.
- **S2 Honour `limit`.** `options.limit` is a cap on records per provider, but the Semantic Scholar bulk endpoint has no `limit` parameter and returns up to 1000. Add an optional `Connector.truncate?(body: string, max: number): string` (return the body cut to at most `max` records, still valid for the library adapter); implement it for Semantic Scholar (cut `data`); in `runDiscovery` (`packages/discovery/src/discover.ts`), after a kept payload, if `returned` would exceed `wanted` (the existing `MAX_WANTED`-capped `options.limit`, default 25) apply `connector.truncate` and cap `returned` and the stored payload text at `wanted`. Other connectors that already honour a limit are unchanged. Document in the connector comment that truncation is applied after the fact, so the request still moved the larger answer.
- **S3** Tests are test-first and the existing 91 discovery tests keep passing.

## Tasks
- **T1** | S1-S3 | test-first | write the new tests first (in `providers.test.ts`/`discover.test.ts` or a new `live-fixes.test.ts`) and observe them FAIL.
- **T2** | S1-S3 | implement until green.
- **T3** | docs | append a Log to this file: RED line, GREEN counts, what is not done.

## Rules
Do NOT commit and do NOT push (the parent verifies and commits); no network; no new dependency. From this worktree root: `cd packages/discovery && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js | grep -E "^# (pass|fail)"` (discovery is 91 passing) and `node_modules/.bin/biome check .` must report exactly 4 warnings and 2 infos, no errors (the `.xml` fixture is not linted; read it in tests with `readFileSync`, resolving it from the source directory because tests run from `dist`: copy it or read it by path relative to `import.meta.url` pointing at `../src/`).

## Log
- T1 / RED (tests added before implementation): `# pass 93`, `# fail 7` (91 existing tests plus 9 new tests).
- T2 / GREEN: `packages/discovery` build succeeded; `# pass 100`, `# fail 0`. Covers S1 real-fixture PubMed counting and whole-run coverage; S2 explicit/default/MAX_WANTED limits, remaining allowance on a later page, adapter-compatible payloads, and unchanged payloads at/below the limit and for other connectors. All 91 existing tests still pass (S3).
- T3 / lint: first Biome run found one formatting error in the new test; corrected it manually. Final check: 4 warnings, 2 infos, no errors; no fixes applied.
- Not done / deviations: none to the requested scope. No live requests, new dependencies, commits, or pushes. The supplied XML fixture is unchanged.
- **Parent review, live**: discovery 100/100 and lint (4 warnings and 2 infos) repeated by the parent. The same five-provider search that found the defects, run again with this code (limit 5, 7 requests): OpenAlex 5, Crossref 5, arXiv 5, **Semantic Scholar 5** (saved payload 7,852 characters; it was 276 records), **PubMed 4** (it reported 0), zero adapter problems.
