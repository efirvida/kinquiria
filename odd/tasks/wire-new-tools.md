# Expose keyword candidates, bibliometrics and ORCID lookup as Pi tools
Objective: three library/discovery functions that already exist (and are tested) become lazily exposed Pi tools with manifests, following the exact pattern of the existing ones.
Branch: `feat/harness-wire-new-tools` (checked out in this worktree, installed offline). Package: `packages/harness`.

## Existing pattern to follow (read these first)
`packages/harness/src/library-tools.ts` (`queryLibrary`, `LIBRARY_QUERIES`, caps, root validation), `packages/harness/extensions/library.js` (read-only tools, `annotations`, `defaultActive: false`), `packages/harness/extensions/discovery.js` (the network tools: `openWorldHint`, `requestBudget`, `credentialsPath`), `packages/harness/src/manifests.ts` (`LIBRARY_CAPABILITIES`, `DISCOVERY_CAPABILITIES`), and the extension tests `packages/harness/extensions/library.test.mjs` and `discovery.test.mjs` (they list tool names; extend them). Registry tests compare capability lists by inclusion; do not make them exact.

## Specs
- **S1** `queryLibrary` gains two read-only query kinds, `keyword_candidates` and `bibliometrics`, using `extractKeywordCandidates` and `bibliometrics` from `@gentle-science/library`. Keyword candidates: build one document per source from its title plus the labels in its `keywordLabels` (resolve ids through the catalog's `keywordLabels`); abstracts are not stored in the library, say so in the tool description. Options: `maxCandidates` (1..100). Bibliometrics: option `top` (1..50). Both return the library's own result plus `problems`. Both are read-only (a test compares file sizes before and after).
- **S2** Pi tools `library_keyword_candidates` and `library_bibliometrics` in `extensions/library.js` (read-only annotations, `defaultActive: false`, explicit `workspace` and `libraryRoot`), manifests `lit.keyword_candidates` and `lit.bibliometrics` in `LIBRARY_CAPABILITIES`. The manifest limitations must say: candidates are proposals for a person, never labels or concepts; bibliometric tables are counts with denominators, not statistics about the field, and are only as complete as the records.
- **S3** `lookupOrcid` in a new `packages/harness/src/orcid-tool.ts`: arguments `{orcid, requestBudget 1..2}`; calls `lookupOrcidRecord` from `@gentle-science/discovery` through `budgeted(fetchfn)` with the same injectable `http` and `fetchHttp({userAgent})` pattern as `acquire-tools.ts`; returns the lookup result unchanged. No library write. Tool `orcid_lookup` in `extensions/discovery.js` (`openWorldHint: true`, `readOnlyHint: true`), manifest `doc.orcid_record` (namespace `doc`) in `DISCOVERY_CAPABILITIES`: network required, no key, limitations say the record is the person's own assertion and that the tool never searches by name.
- **S4** All new tools start inactive and appear in `capability_search`; describing one activates only that tool (extend the extension tests).

## Tasks
- **T1** | S1-S4 | test-first | write the tests first (`packages/harness/src/library-tools.test.ts` additions, a new `packages/harness/src/orcid-tool.test.ts`, and the extension test additions) and observe them FAIL; for ORCID use `recordedHttp` with a hand-written v3.0-shaped record; cases: invalid iD makes zero requests, budget exhausted, found record returned.
- **T2** | S1-S4 | implement until green.
- **T3** | docs | append a Log section to this file: RED line, GREEN counts, what is not done.

## Rules
Do NOT commit and do NOT push (the parent verifies and commits); no network; no new dependency. From this worktree root: `cd packages/harness && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js extensions/*.test.mjs | grep -E "^# (pass|fail)"` (harness is 162 passing) and `node_modules/.bin/biome check .` must report exactly 4 warnings and 2 infos, no errors. Keep `grep -c` of nothing else: do not touch files outside the surfaces below.

## Log

- RED: prescribed harness command exited 2 before implementation: TS2345 for the new query kinds and TS2305 for the missing `lookupOrcid` export. Two test-only exact-optional-property errors were corrected as well; no runtime RED count was produced.
- GREEN: packages/harness reports `# pass 182`, `# fail 0` (20 additional tests), covering S1-S4.
- Biome: initial check found formatting/import errors in the additions; corrected manually. Final `node_modules/.bin/biome check .`: `Checked 157 files in 284ms. No fixes applied.` — 4 warnings, 2 infos, no errors.
- Not done: no live network verification (forbidden), no commits or pushes. Budget exhaustion is exercised using an injected, already-exhausted client because the public lookup uses one request and its allowed budget is at least one. No base-commit differential scratch run was performed; the existing query and extension regression tests remain green.
- **Parent review**: tests and lint repeated by the parent (harness 182/182; lint 4 warnings and 2 infos). Behaviour run on a two-work library: `keyword_candidates` marks "mesh" (declared) and "adaptive mesh refinement" (inferred) correctly; `bibliometrics` years and keyword counts match the records; both queries leave the library byte-for-byte unchanged; `maxCandidates` above 100 is refused; an invalid iD makes 0 requests and a 404 is `not_found` after exactly 1.
- **Defect found in the parent's check, in the earlier extractor (not in this wiring)**: a trigram crossed the boundary between the title and the first declared keyword ("elliptic problem mesh"). Tracked as a follow-up fix to `keyword-candidates.ts`.
