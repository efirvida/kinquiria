# Scopus: an empty result set is not one result
Objective: found live with the owner's key. A Scopus search with no hits answers HTTP 200 with `"opensearch:totalResults":"0"` and `"entry":[{"@_fa":"true","error":"Result set was empty"}]`. The library adapter already drops that placeholder (0 entries), but `scopus().count(body)` in `packages/discovery/src/providers-more.ts` counts it, so coverage said `returned: 1` for an empty search, and pagination logic sees a non-empty page.
Branch: `fix/discovery-scopus-empty-count` (checked out here, installed offline). Package: `packages/discovery`.

## Specs
- **S1** `scopus().count(body)` counts only real entries: those without an `error` key. An answer with only the placeholder gives `0`; a body that is not the Scopus shape still gives `undefined`. `nextPage` for Scopus must not ask for another page after such an answer (it already stops on a short page; assert that).
- **S2** A discovery test over `runDiscovery` with a recorded empty Scopus answer (use the body shape above, hand-written) asserts coverage `returned: 0`, `status: "ok"`, one request, and no payload kept for ingestion that would count as a result.

## Tasks
- **T1** | S1-S2 | test-first | add the tests to `packages/discovery/src/live-fixes.test.ts` first and observe them FAIL.
- **T2** | S1-S2 | implement until green.
- **T3** | docs | append a Log: RED line, GREEN counts.

## Rules
Do NOT commit and do NOT push (the parent verifies and commits); no network; no new dependency. `cd packages/discovery && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js | grep -E "^# (pass|fail)"` (discovery is 100 passing) and `node_modules/.bin/biome check .` from the root: exactly 4 warnings and 2 infos, no errors.

## Log
- RED (T1, S1-S2): `# pass 102`, `# fail 3` with the five new Scopus regression tests before implementation.
- GREEN (T2, S1-S2): `# pass 105`, `# fail 0` for `packages/discovery` after sharing the filtered Scopus count between coverage and pagination. Empty-response payloads remain retained but ingest as zero entries.
- **Parent review, live**: discovery 105/105 and lint (4 warnings and 2 infos) repeated by the parent. The real Scopus query that has no hits (`title:"mesh refinement" AND author:Zienkiewicz`, 2000 to 2020), run through `runDiscovery` with the owner's key from the environment: `ok returned=0 requests=1`, where it reported `returned=1` before; the key appears nowhere in the run record.
