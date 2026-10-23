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
- **T3** | S4 | parent, test-first | pending
- **T4** | S5 | parent, test-first | pending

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
