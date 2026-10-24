# Ledger gaps — #23, #20, #21, #26
Objective: close the remaining acceptance criteria of the four ledger issues left open by the 2026-10-23 backlog audit, or record why one stays open.
Branch: one branch and PR per issue, from `main`. Authorization: owner handoff `odd/handoff-system-ready.md` (front 2), unattended.

## Specs

- **S1 — #23 conflict event.** When `recoverInterrupted` returns `conflict-preserved`, the ledger appends one `conflict` event naming the entities the pending transaction touched. The event admits nothing and resolves nothing. Repeating the recovery does not record the conflict twice. `check()` stays read-only.
- **S2 — #23 `event-without-entity`.** Emit it or remove it from the type, with a reason.
- **S3 — #20.** An invalid `append` lists every problem. A concurrent writer is either refused by an exclusive writer lock, if that stays contained, or declared out of scope by an ADR ("single writer").
- **S4 — #21.** Deleting `ledger/index` and reindexing yields a byte-identical index.
- **S5 — #26.** Reindexing twice yields an identical index; the index is invariant to event-order permutations over inputs from a hand-written seeded generator (no `fast-check`); retracting a source makes dependents stale, transitively, if a retraction operation fits one PR, otherwise a spec and a child issue.

## Tasks

- **T1** | S1,S2 | parent, test-first | done — see L1
- **T2** | S3 | parent, test-first | done — see L2
- **T3** | S4 | parent, test-first | done — see L3
- **T4** | S5 | parent, test-first | done — idempotence and permutation (L3), retraction (L4)

## Log

- **L1 — #23.**
  - **RED.** Three assertions in `packages/ledger/src/recovery.test.ts` failed with no `conflict` event in the log: the two existing conflict-preserving recovery tests (now expecting exactly `conflict:<txId>`) and the new `emits one conflict event when recovery preserves an external edit, and only once` (`actual: 0, expected: 1`).
  - **GREEN.** `FileLedger.recordConflict` in `engine.ts`, called on the `conflict-preserved` path of `recoverInterrupted`. Event `conflict:<txId>`, type `conflict`, outcome `blocked`, `used` = the entities named by the pending event and staged bytes, `generated` empty, note with the problems and the retained paths. It goes through `append`, so it is validated and journaled like any event-only append. Ledger 130/130.
  - **Changed invariant.** The two older tests asserted that a conflicting recovery leaves the event log unchanged. They now assert that only the conflict record is added and the transaction's own event is still absent. A refused `commitTransaction` retry still writes nothing.
  - **S2 decision: removed.** `event-without-entity` was declared and never emitted. A committed change whose file is gone is already reported as `missing-file` at the entity's path (`recovery.test.ts`, "missing-file" case), which is the actionable form. Emitting a finding for every event whose `used`/`generated` names an entity with no file would flag legitimate event-only appends, including the new conflict record, and would change `research check` output on existing records. Type-only removal: no RED; verified by `tsc --build` and `git grep` (no other use).
  - **Scope.** Only the `conflict-preserved` path records a conflict. A `commitTransaction` refused at validation (declared base diverges) wrote nothing before and still writes nothing: the caller gets the problems and no transaction exists to recover.
- **L2 — #20.**
  - **Invalid append.** New test `rejects an invalid event with every problem listed, writing nothing` (`packages/ledger/src/writer-lock.test.ts`) asserts the exact list of 12 problems and an unchanged tree. It passed on first run, because `append` already returned every problem. Mutation check: making `append` return only the first problem failed it (`✖ rejects an invalid event…`); restored.
  - **Decision: lock, not ADR.** The handoff allowed a writer lock if contained. ADR-0002 already names "a serialized local writer" as the default and leaves locking as an M1 implementation detail, so the lock enforces the existing decision and needs no new ADR.
  - **RED.** Four lock tests failed before the lock existed: a live holder, a stale holder, another host, and an unreadable lock all let `append` through.
  - **GREEN.** `withWriterLock` in `engine.ts`: exclusive create (`wx`) of `ledger/writer.lock` with pid, hostname and time, removed in `finally`. A held lock refuses with one problem and writes nothing; a dead holder on this host is reported as stale, never taken over; another host is refused. Readers take no lock. Recovery's conflict record goes through the unlocked append inside the same lock. Ledger 137/137.
  - **Limits.** One host, local filesystem. Exclusive create on NFS or synced folders is not tested. A crash leaves a stale lock that a human removes; there is no automatic takeover, by design (no silent resolution). The concurrency test uses a real second process as the holder; two processes racing to write are not exercised.
- **L3 — #21 and two criteria of #26.**
  - **API.** `FileLedger.indexSnapshot()`: canonical JSON, entities sorted by path, events sorted by id (the index is a projection; history order lives in `events.jsonl`), `builtAt` excluded.
  - **RED.** `packages/ledger/src/index-rebuild.test.ts`: after `rm -rf ledger/index` + fresh reindex the snapshot matched but `watermark.json` differed only in `updatedAt` (`…30.067Z` vs `…30.107Z`), in both `rebuilds a deleted ledger/index byte-identically` and the seeded variant. The permutation test failed at seed 2: `entity map differs after permuting events.jsonl`, `claims/C-0002.json` ended at `tx-3` instead of `tx-6`. Idempotence passed on first run (no RED; it pins existing behaviour).
  - **GREEN.** `updatedAt` is now the `ts` of the event of the last committed transaction (`""` when none), in `advanceWatermark` and `reindex`; the unchanged rule still ignores it. In `reconciledHistory`, a replace/delete whose base producer sits later in the log now takes that producer (when it does not build on the entry itself) instead of missing it; a create ignores a delete that builds on its own bytes. Ledger 141/141; existing branch/conflict tests unchanged.
  - **Tests.** `rebuilds a deleted ledger/index byte-identically`, `rebuilds byte-identically for several seeds…`, `reindexing twice yields the same index…`, `yields the same entities and events for 60 seeded permutations…`, `never silently picks a different entity map…` (mulberry32, no `fast-check`).
  - **Limits.** A recreate after a delete carries no hash link, so only log position orders it; the permutation property therefore holds for histories without recreate, and for recreate histories the test only requires a match or a reported conflict. Retraction (rest of #26) is not done.
  - **Slice boundary.** One PR of about 420 lines, slightly over the 400 budget. The reconciliation fix exists only because the property test found the bug, so test and fix are one work unit and do not split cohesively.
- **L4 — retraction, last criterion of #26.**
  - **API.** `FileLedger.retractSource(id, { reason, agent })` appends `retraction:source:<id>` (type `retraction`, `used` the source, `generated` empty, reason in `note`) through `append`; repeating it records nothing, an empty reason is refused with nothing written. `FileLedger.stale()` returns `{ retractedSources, claims, artifacts, questions }`, each item `{ id, because }` with `because` the retracted sources it traces to; sorted, computed to a fixed point from the index. Both are on the `Ledger` interface. No entity file is edited; a reindex from scratch gives the same answer.
  - **Rules.** Edges: a link's target (source, artifact or claim) → its claim; a used entity → each artifact an event generated; a claim → its questions. Retraction events seed the sources and add no edges.
  - **RED.** `packages/ledger/src/retraction.test.ts`: 20 tests, all failed with `TypeError: ledger.retractSource is not a function` (15) or `ledger.stale is not a function` (4, the ones that never retract), plus `tsc` `TS2339` on both names.
  - **GREEN.** Ledger 161/161 (141 + 20); biome lint at baseline (4 warnings, 2 infos); typecheck clean. Full `pnpm test` stopped at the load-sensitive harness test (`rejects a FIFO without blocking the public readPdf deadline`, ETIMEDOUT); the other packages passed run alone (cli 16, compute 13, core 45, library 209, writing 36) and harness alone passed 49/49.
  - **Tests.** `reports nothing before any retraction`, `marks every dependent stale, transitively…` (S → C1 → A1 → A2 → C2 → Q), `records one retraction event, and none again…`, `refuses an empty reason…`, `leaves unrelated claims out and every entity file untouched`, `keeps impact() direct-only`, `gives the same answer after a reindex from scratch`, `collects every retracted source…`, and 12 seeded graphs against a naive reference closure (mulberry32, no `fast-check`).
  - **Decision on `impact()`.** Unchanged and direct-only. Its callers and tests (`queries.test.ts`, `acceptance-identity-ops.test.ts`, `catalog.ts`) read it as "what depends directly on this source"; making it transitive would change library behaviour. `stale()` is the transitive query.
  - **Limits.** The handoff and `research` CLI do not show staleness yet. Only sources can be retracted, and a retraction is not undone; the first reason wins. Check results are not marked by it; they stay revision-bound as before.
  - **Slice boundary.** One PR of about 431 lines (143 in tracked files, 288 in the new test file), slightly over the 400 budget; the operation, the query and their tests are one work unit.
