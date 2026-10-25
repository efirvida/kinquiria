# M2 bibliography corrections: bounded verification complete

The requested bibliography defects are corrected and independently rechecked.
This is not completion of all M2: formula extraction remains deferred (#59),
fetch/parse capabilities are separate, and no independent corpus field-fidelity
reference exists. Historical `results.json`, expectations and the original
bibliography remain unchanged.

## Review path

1. Read `packages/library/README.md` for the current public behavior and limits.
2. Run `pnpm --filter @gentle-science/library test` for the committed regressions.
3. Inspect `packages/library/src/m2-regressions.test.ts` for exact input/outcome,
   accounting, raw/provenance retention, binding and compatibility assertions.
4. Read the sanitized snapshots in `review-evidence/` with the chronology below.
   These are captured observations, not a new executable benchmark oracle.

## Corrections and independent results

| Rule | Final evidence |
| --- | --- |
| Missing title does not discard valid siblings | Per-entry pending with citekey reason/raw; valid sibling commits |
| Container ISBN is not chapter identity | Equal/missing incoming title abstains; compatible work-level identifiers still reuse |
| Reused input remains inspectable | Append-only import raw/assertions and attempt provenance; accepted history unchanged |
| Pending reimports do not inflate identity | Equivalent import pending reuse; references scoped to route and citing version |
| Batch order is not admission policy | Mixed no-ID/DOI siblings produce one Source and one pending in both orders; input outcome order retained |
| Bounded BibTeX field/name fidelity | Declared accent/name/sentinel/kind/field fixtures pass; unsupported TeX retained |
| Other adapters retain their contracts | RIS/CSL stored names and author queries match baseline in affected differential fixtures |
| Rejection remains canonical-state inert | Exact legacy three-error negative-reference diagnostic; zero counts and unchanged bytes |

Independent initial verification found B1–B4 after the original full suite passed:
new order dependence, incomplete reference-route pending reuse, shared non-BibTeX
name/query changes and an extra rejection diagnostic. One correction batch
observed RED (41 tests: 36 pass, 5 fail) then GREEN (41/41; library 203/203).
The blocker-only independent recheck resolved all four. It checked both orders,
no-key reference attempts, valid citing-version/route isolation, exact error
lists, direct retained-record validation, and 12 affected differential fixtures.
Original source/version/asset/EvidenceLink/check bytes and public revision-bound
check history remained unchanged in seeded isolated probes.

`review-evidence/blockers.json` and `differential.json` are exact sanitized
recheck snapshots. `source-manifest.json` pins the five files refreshed for that
recheck. Initial differential covered 25 fixtures per version across BibTeX,
RIS, CSL, recorded providers and admission/reference/query paths. Recheck was
limited to blockers, not another audit. Its saved-output comparator initially
used the buggy baseline for requested BibTeX corporate-author counts; comparing
that requested correction against the retained original-current oracle passed
12/12 without rerunning application probes. No remaining blocker was reported.

## Real bibliography: retained pre-correction functional observation

The independent initial pass checked the original file hash against both
retained expectations, then admitted it twice on isolated state with different
import IDs. **This preceded the B1–B4 correction; it was not repeated on the final
candidate.** `review-evidence/corpus-before-blocker-correction.json` preserves
that exact observation, not a final-candidate corpus benchmark.

| Measure | First attempt | Second attempt |
| --- | ---: | ---: |
| Accounted outcomes / aliases | 283 / 283 | 283 / 283 |
| New Sources / versions | 233 / 233 | 0 / 0 |
| New authors / authorships | 853 / 853 | 0 / 0 |
| New pending identities | 50 | 0 |
| Actions | 233 new, 50 pending | 233 reused, 50 pending |

One entry diagnostic was retained. The snapshot's two `failures` refer to the
old frozen 282-entry/alias expectations, versus 283 actually observed. This is
the historical reference-count error already disclosed in the original README;
no expectation was edited to manufacture a pass. Bibliographic field fidelity
was not corpus-scored and no human/scientific validation is implied.

## Functional checks and operational failures

Final parent command, after the B1–B4 correction:

```sh
pnpm test && pnpm typecheck && pnpm lint && git diff --check
```

Observed exit 0: **468/468 tests** (core 45, ledger 122, library 203, compute 13,
harness 49, writing 36), typecheck and diff-check pass. Lint exits 0 with four
existing warnings and two infos. The prior candidate passed 461/461 before the
independent blockers were found; that was not independent proof.

The first independent-verifier launch failed before execution with WriteStream
`errno -122`; no probes ran. User-authorized cleanup removed three stale
user-owned verification copies under `/tmp`, with no active process references,
reducing temporary quota usage from 9500 MiB to 599 MiB of 9507 MiB. The active
session, applications, locks, sockets and unknown temporary directories were
preserved. The resumed verifier used approximately 51 MiB of source-only scratch,
not dependency/cache copies. Cleanup restores capacity, not correctness proof.

## Scope limits

- No formula/table attempt, new backend, model call, install or download.
- No historical experiment rerun or result rewrite; no claim of a final corpus
  field benchmark, general order-independent fuzzy resolution or human truth.
- Equivalent pending dedup is conservative; differing metadata may remain
  separate uncertain alternatives. No name-based author identity merge.
- BibTeX decoding handles six accent marks on ASCII letters, not arbitrary TeX.
- No push, PR, merge, issue closure or complete-M2 claim.

Tracking, exact worker/check history and local commit boundaries are recorded in
`odd/tasks/m2-review-corrections.md`.
