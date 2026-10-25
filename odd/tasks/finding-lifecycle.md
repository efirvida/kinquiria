# Review findings lifecycle derived from checks (ADR-0012 decision 5)

Objective: the ledger answers, for a subject, which review findings are `open`, `addressed` or `confirmed`, derived from existing revision-bound checks. No new stored state, no tool wiring (the orchestrator wires a read tool afterwards).

## Allowed edit surfaces

packages/ledger/src/**
packages/core/src/checks.ts
packages/core/src/checks.test.ts
odd/tasks/finding-lifecycle.md

## Rules (ADR-0012 decision 5, ADR-0001)

- A **finding** is a check with outcome `fail` on some revision of a subject, for one dimension.
- `open`: no check on a later revision of that subject and dimension, and the subject's current revision is still the failing one.
- `addressed`: the subject has moved to a later revision since the failing check, but no qualifying later review exists. A new revision alone never confirms anything: a fix asserted by its author stays `addressed`.
- `confirmed`: a later check with outcome `pass`, same subject and dimension, on a revision later than the failing one, performed by a reviewer that is **separate**: `performedBy.id` differs from the failing check's reviewer *and* from whoever produced the newer revision, if the ledger records that. If the ledger does not record the revision's author, say so in the result as a limitation and require only the reviewer difference. `mechanical` exposure counts as a review pass. Record the confirming check id.
- A later `fail` on a later revision does not confirm an unconfirmed finding and is itself a new finding. It does not erase an earlier qualifying confirmation: checks carry no issue identity, so a later failure cannot be assumed to have the same cause. `inconclusive` or `not_run` never confirm.
- Revision ordering must come from the ledger's own history (events or revision chain), never from string comparison of hashes. If order cannot be established, the status is `addressed` with a limitation, never `confirmed`.

## Deliverable

- An engine method, e.g. `findings(subject: EntityRef, dimension?: CheckDimension): Promise<readonly FindingStatus[]>`, near `checks()` in `packages/ledger/src/engine.ts` (or a sibling module if engine.ts is too large; follow local style). `FindingStatus` carries at least: finding check id, dimension, failing revision, status, confirming check id when confirmed, current revision, limitations.
- Tests first (RED then GREEN) with real ledger fixtures as existing engine tests do: open; addressed by a new revision; self-assertion by the same reviewer stays addressed; confirmed by a separate reviewer on a later revision; later fail opens a new finding without erasing prior confirmation; inconclusive does not confirm; unknown ordering never confirms.
- Run `packages/ledger` and `packages/core` tests and typecheck. pnpm can time out; use `tsc --build` and `node --test` directly. Run `biome check .` at the repo root before handing back (baseline 4 warnings, 2 infos).

## Observed

Implemented `FileLedger.findings(subject: EntityRef, dimension?: CheckDimension)`
returning `Promise<readonly FindingStatus[]>`. The exported result type includes
`findingCheckId`, `dimension`, `failingRevision`, `status`, optional
`confirmingCheckId`, optional `currentRevision`, and `limitations`. No new stored
state or tool wiring. Existing `checks()` behavior is unchanged.

The method reads reconciled, admitted transaction history and retained check
bytes, not drifted live files or a potentially stale in-memory index. Revision
order follows same-path byte-hash ancestry, never hash sorting or timestamps.
Nonadjacent revisions work. Unknown revisions, missing ancestry, ambiguous
repeated hash occurrences, or an unavailable/ambiguous current revision produce
`addressed` with `Revision ordering could not be established from admitted history.`
Revision aliases and canonical hashes are not resolved as byte-hash identities.

Admitted transaction envelopes require `author.id`; confirmation excludes both
that revision author and the failing check's reviewer. No missing-author fallback
is needed for this admitted-history source. An authorless transaction is not
admitted by the existing validator. Mechanical review passes qualify. Per the
orchestrator's clarification, a v3 failure creates a new open finding while the
v1 finding retains its v2 confirmation and confirming check id. These are check
histories, not issue identities.

Test-first evidence after the orchestrator supplied dependencies:
- RED: `node_modules/.bin/tsc --build packages/core packages/ledger` failed with
  TS2339 because `FileLedger.findings` did not exist (and a consequent TS7006 on
  the untyped result mapping).
- GREEN: `node_modules/.bin/tsc --build packages/core packages/ledger && node --test packages/ledger/dist/findings.test.js`
  passed all 12 real-ledger lifecycle tests.
- `node --test packages/ledger/dist/*.test.js`: 182 passed, 0 failed.
- `node --test packages/core/dist/*.test.js`: 134 passed, 0 failed.
- `node_modules/.bin/tsc --build`: passed for the full repository.
- `node_modules/.bin/biome check .`: passed with the baseline 4 warnings and
  2 infos, no errors, after correcting formatting in the new implementation and
  tests. No unrelated diagnostics were changed.

Tests cover open/addressed, both reviewer separations, mechanical confirmation,
fail/inconclusive/not_run, preservation of earlier confirmation after a new
failure, unknown ordering, subject/dimension isolation, same-revision rejection,
nonadjacent ancestry, repeated-hash ambiguity, and the existing checks query.
Test fixtures use system temporary directories removed by teardown. No commits.
