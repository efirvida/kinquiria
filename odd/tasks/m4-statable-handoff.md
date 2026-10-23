# M4 statable-claims handoff and evidence in the export (#57)
Objective: close the three product items of #57 so a reuser can tell what may be stated, find the evidence checks point to, and not misread claim-level check lines; round C (new questions, another paper) is a later, separately frozen run.
Branch: `feat/m4-statable-handoff` from `b882cdd` (independent of PR #68). Forecast: 400–700 authored lines (ledger handoff + export, tests, docs), one PR. Checks: node:test RED/GREEN in `packages/ledger`, pnpm test/typecheck/lint, M6 record re-export as a functional check.

## Specs

- **S1 — Authorized.** User: "si" to "1 + 2: autorizas push/PR de M3 y arranco M4 con #57". Read-only `gh` authorized earlier. No push/PR/merge for this branch until renewed; no new dependencies, no LLM runs (round C needs its own authorization and frozen protocol).
- **S2 — Statements, derived not judged.** `buildHandoff` adds per-claim statements, derived mechanically from recorded links and checks (never a verdict on correctness, ADR-0001):
  - `statable` only if ≥1 supporting link is *confirmed* (≥1 locator-validity and ≥1 semantic-support check on its current revision, all pass) and no refuting link exists; it carries scope, every declared limitation (mention with qualifier `limits` and non-empty `by`, as in `packages/writing`) with quote and declarer, and the supporting link's source and page.
  - `contested` if a confirmed supporting link and a refuting link both exist: do not state as supported; name the counter-evidence.
  - `do_not_state` otherwise (refuted without confirmed support, no supporting link, support not confirmed), with the reason; and for every claim when integrity is not ok.
- **S3 — Evidence in the export.** `exportReadable(target, { evidenceRoot })` copies each check's `evidence` file into `evidence/<path>`, or records it `absent`, `refused` (absolute or escaping the root) or `unresolved` (no root given); statuses in the result and `manifest.json`. Source PDFs are never copied; the handoff lists each source with DOI (from `<libraryRoot>/sources/<id>.json`, default `<ledger>/library`) and the asset hashes its links point to. Manifest hashes raw bytes (was UTF-8-decoded, wrong for binary files).
- **S4 — Check-line wording.** The claim-level empty line says that the claim itself has no checks and that support is judged on its links; the link-level empty line names the link.
- **S5 — Compatibility.** Existing handoff/export behavior otherwise unchanged; `packages/writing` untouched (rules mirrored, not moved: `ledger` cannot import `writing`). Existing M4 records/results immutable.

## Tasks

- **T1** | S2,S4 | delegated worker, test-first | done — statements + wording in `handoff.ts` (L2).
- **T2** | S3 | delegated worker, test-first | done — export evidence, sources, manifest byte hash (L2).
- **T3** | S1–S5 | parent + checks | done — M6 re-export (L3), ledger README, m4 README note, `export_record.mjs` passes `evidenceRoot`; local commits.

## Log

- **L1** — Explorer handoff: `renderChecks` (`handoff.ts:343`) shared by claim and link lines; `CheckRecord.evidence` (`core/src/checks.ts:88`) never read by ledger; `exportReadable` (`engine.ts:1167`) copies top-level dirs, manifest hashes `readFileSync(..., "utf8")` (`engine.ts:1232`). M6 evidence pointers are repo-relative (`experiments/m6/review/responses-jd-judge-{a,b}.json`); S-0001 DOI `10.1002/we.2419` in `experiments/m6/work/library/sources/S-0001.json`.
- **L2** — Worker (context backstop) under the parent's contract. RED: tsc 17 type errors on the new tests (missing `statements`/`sources`/`evidence`/options), then emitted runtime RED 5 new fail / 8 existing pass. GREEN after two corrections: `exportReadable` now calls `reindex()` (not `ensureIndexed()`) because checks committed after the last index were invisible to the evidence scan — this rebuilds the source ledger's disposable index on export; `ClaimStatement.scope` keeps the raw stored scope (render strips the prefix). Additions: non-file evidence counts as `absent`; limitation requires `by` other than the handoff's `"?"` placeholder. The `evidence/` collision refusal is implemented but untested. Parent re-ran: workspace pnpm test 479/479 (6 packages, 0 fail), typecheck 0, lint 4 warnings/2 infos (same as baseline, all in library/writing). Parent reviewed the statement rule against S2.
- **L3** — Functional: `node experiments/m4/export_record.mjs experiments/m6/work 57-check` (private, ignored): problems [], 8 evidence pointers copied (2 judge files), Statements C-0001 statable (scope BEM/lifting-line, page 1, limitation L-0002 quote, confirmed), C-0002 do not state (refuted by L-0003), C-0003 statable (attribution scope); Sources S-0001 doi 10.1002/we.2419 + PDF hash; old empty-check wording 0 occurrences. Not a reuse round: no stranger run, M4 gate verdict (fail 6/7) unchanged. Not done: round C (needs authorization for LLM runs + frozen protocol on another paper), human test #58, CLI #56, independent verifier (no declared high-risk item; export contract change is additive and backward compatible). No push/PR.
