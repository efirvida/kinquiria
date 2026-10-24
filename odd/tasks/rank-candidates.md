# Rank candidates by how many library sources cite them
Objective: `listCandidates` (`packages/harness/src/candidates-tool.ts`) lists pending references that carry a DOI, one per DOI, in DOI order. Order them by evidence the library already holds: how many distinct sources of the library cite each one. Deterministic, proposes only; **a person still accepts** (`library_accept_candidate` is unchanged and still asks).
Branch: `feat/harness-rank-candidates` (checked out here, installed offline). Package: `packages/harness`; `packages/library` only if S1 needs it.

## Honest limit to state in the tool description and in the Log
Every source imported from a search is admitted without a relevance judgement, so "cited by N sources" counts sources of the library, not sources a person accepted. A relevance record (the future classifier) is what would let it count accepted ones. Do not call these "accepted" anywhere.

## Specs
- **S1 Who cites a pending reference.** Determine, for each pending record, the source whose version cited it. Inspect `PendingRecord` (`importId`, `position`), `CitationMentionRecord` (`importId`, `position`, `citingVersionId`) and `admitReferences` in `packages/library/src/admission.ts` to see which records link a pending reference to its citing version. If a link already exists use it. If it does NOT (pending references from `admitReferences` carry no citing version), add an optional `citingVersionId` to `PendingRecord` (`packages/library/src/records.ts`, validated as an internal id when present) and set it in `admitReferences` for the pending records it creates; existing records and tests must keep passing and existing pending records without it simply do not count. Say in the Log which case it was.
- **S2 Ranking.** Each candidate gets `citedBy: string[]` (distinct source ids, sorted) and `citedByCount`; the list is sorted by `citedByCount` descending, then by DOI ascending. A candidate whose citing source cannot be determined has `citedByCount` 0 and sorts last. `withoutIdentifier`, `omitted`, the 200 cap and `limit` behave as before; ranking applies before the cap.
- **S3** The `library_candidates` tool description (`packages/harness/extensions/library.js`) says candidates are ordered by how many library sources cite them, with the limit above. The `literature-review` skill step 5 (`packages/harness/skills/literature-review/SKILL.md`) says candidates arrive ranked that way and that the person still decides; keep every other step as is.
- **S4** `acceptCandidate` is untouched.

## Tasks
- **T1** | test-first | tests first in `packages/harness/src/candidates-tool.test.ts`: three sources whose enrichments cite overlapping DOIs (one DOI cited by all three, one by two, one by one); the order and counts; a tie broken by DOI; the cap applied after ranking; a pending record with no determinable citing source counts 0 and sorts last; read-only (library bytes unchanged). Observe it FAIL.
- **T2** | implement until green (existing 194+ harness tests and all library tests keep passing).
- **T3** | docs | append a `## Log`: RED line, GREEN counts, which S1 case applied, the honest limit.

## Rules
Do NOT commit and do NOT push (the parent verifies and commits); no network; no new dependency. `cd packages/harness && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js extensions/*.test.mjs | grep -E "^# (pass|fail)"`, `cd packages/library && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js | grep -E "^# (pass|fail)"` (none may fail), and `node_modules/.bin/biome check .` from the root: exactly 4 warnings and 2 infos, no errors.

## Log
- T1 RED: harness `# pass 200`, `# fail 2` before implementation; optional-field validation RED in library: `# pass 408`, `# fail 1`.
- T2 GREEN: harness `# pass 202`, `# fail 0`; library `# pass 409`, `# fail 0`, using the exact commands above. Tests cover three overlapping citing sources, duplicate references from one source, DOI ties, unknown origins last, limits and cap after ranking, and unchanged library/ledger bytes.
- S1 missing-link case: `admitReferences` created mentions only for resolved references; unresolved pending records had neither a citing version nor a corresponding mention. Added optional internal-id-validated `PendingRecord.citingVersionId` and set it on new reference pending records. Legacy records without it count zero; no backfill or guessed origin.
- S2–S3: return distinct sorted source ids and counts, rank before limiting, and describe that ranking in the tool and skill step 5. S4: `acceptCandidate` unchanged.
- Honest limit: search imports are admitted without a relevance judgement. “Cited by N sources” counts sources of the library, not sources a person judged relevant. A future relevance record/classifier would enable that distinction.
- Biome: `Checked 166 files in 344ms. No fixes applied.`; exactly 4 warnings and 2 infos, no errors. Initial formatting errors in the changed harness files were corrected manually.
- Test fixture correction after first implementation run (`# pass 201`, `# fail 1`): separated a DOI from BibTeX closing braces with whitespace; DOI extraction itself was intentionally unchanged. Strengthened duplicate-reference coverage with differing reference titles.
- No commit, push, network, dependency changes, or changes to other skill steps. No separate focused runner or base-code differential command was supplied; verification used the exact authorized package commands, not an invented runner or scratch checkout.
- **Parent review, live**: harness 202, library 409 and lint (4 warnings and 2 infos) repeated by the parent. Three real papers (38, 25 and 31 references deposited at Crossref) enriched with the owner's contact email: 94 pending references, 23 with no identifier; the top eight candidates by `citedByCount` were seven cited by `S-0001` and `S-0002` together (count 2, e.g. `10.1016/0021-9991(90)90196-8`, `10.1103/physrevd.54.7361`) and, after them, those cited by one source; the order is count descending then DOI, and the 50 left over are counted in `omitted`.
- The worker mentions correcting a test fixture's DOI delimiter; `git diff` shows no change to the DOI extraction itself.
