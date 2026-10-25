# M1 integrity report — recoverable durable ledger

Date: 2026-10-17. Branch: `feat/m1-ledger-integrity` (from `main` @ `07583ef`).
Scope: the architecture's M1 definition — durable integrity and identity
(ARCHITECTURE.md §11.3, ADR-0002, §22.2) — implemented in `packages/ledger`,
satisfying the `Ledger` surface declared in `packages/ledger/src/index.ts`.

Delivery: 9 work-unit commits `b66d8ba`, `9acb058`, `169eacc`, `2845579`,
`69844f9`, `96d06dd`, `303c550`, `c8eb602` (+ the report commit). At report
time: ledger 73/73, core 45/45, root typecheck/biome/diff-check exit 0.

## What was built

- Write protocol (T2): every write is a transaction — validate envelopes and
  declared base hashes against live bytes, stage bytes + snapshot prior bytes,
  durable `prepare`, publish by atomic rename, durable canonical event line,
  durable `commit`. Only a durable commit admits a revision; admitted revision
  bytes are retained by hash. Retries with the same `transactionId` are
  idempotent; a different payload under one identity is a conflict.
- Reconciliation and recovery (T3): `check()` reports drift without resolving
  it; `recoverInterrupted(txId)` finishes prepared transactions idempotently
  at every protocol window; `repairTruncatedTail()` quarantines damaged
  event-log tail bytes; `restoreFromSnapshot()` restores exact prior bytes.
- Derived index (T4): `reindex()` rebuilds from committed state and the valid,
  unique event lines only; drift and truncated events are bounded diagnoses,
  never indexed as accepted facts. The index is disposable.
- Queries (T5): `checks(subject, revision?)` with revision binding (identity =
  hash of the exact stored bytes) and input-staleness semantics;
  `lineage`, `impact`, `checkCoverage` (a denominator of outcomes per
  dimension, `not_run` for unchecked subjects — never a verdict).
- Identity contracts (T6): internal IDs are the primary key; external
  identifiers are provenance-carrying assertions; merges/splits are new
  `IdentityEvent`s with mapping and reason; links, locators, versions, assets
  and checks are never silently moved or inherited; `ReAdmissionReceipt` pins
  re-admission idempotence. Importers stay out (M2).
- Git-conflict scenario (T7): real temporary repositories, below.
- Portable export (T8): `exportReadable()` writes a self-describing package
  (entities, events, journal, revisions, README in plain prose, sha256
  manifest) that a fresh `FileLedger` reopens directly — no Pi session.

## Recovery scenarios: §11.3 table vs. evidence

| §11.3 scenario | Implemented behavior | Evidence (tests) | Commit |
| --- | --- | --- | --- |
| Crash before `prepare` durable | Staging is diagnostic only, never admitted; reported as `unadmitted-staging` | `treats orphan staging without a prepare record as unadmitted diagnostics` | 169eacc |
| Crash between `prepare` and replacements | `recoverInterrupted` completes from retained staging; staged bytes verified against the manifest | `completes a transaction interrupted after prepare` | 169eacc |
| Crash mid multi-file replacement | Step-idempotent publish: already-published files are skipped, base-matching files are replaced, divergent live bytes are a preserved conflict | `completes a transaction interrupted after publish without duplicating files` | 169eacc |
| Crash after replacements, before `commit` | New files are not auto-admitted: recovery finishes the prepared transaction from its own manifest, then commits | `completes a transaction interrupted after the event line` | 169eacc |
| Crash after `commit`, before index update | The index is rebuilt from committed state; watermark refreshed by `reindex` | `rebuilds counts from committed transactions and events` | 2845579 |
| Truncated / missing JSONL line | `check()` reports `truncated-journal-line`; `repairTruncatedTail` quarantines the damaged bytes verbatim and repairs to the last valid segment; mid-journal corruption is refused for human recovery | `isolates a truncated journal tail and preserves the damaged bytes`; `refuses to index truncated event lines` (2845579) | 169eacc |
| Duplicate event | Same id + same bytes: idempotent replay. Same id, different payload: `event-id-conflict`, surfaced in `conflicts`, both payloads preserved, never chosen by timestamp | `replays a duplicate event with identical payload idempotently` (9acb058); `detects a duplicate event id with different payloads as a conflict` | 169eacc |
| Manual edit without event | `content-hash-mismatch`; the edited bytes stay in place and the admitted revision stays retained; explicit re-import admits it as a new revision | `detects a manual edit as content-hash-mismatch, preserving both versions` | 169eacc |
| Missing file / event without snapshot | `missing-file` drift; `restoreFromSnapshot` restores exact prior bytes; unrecoverable cases remain findings, not fiction | `reports a committed entity file that disappeared` + `restores exact missing bytes from a transaction snapshot` | 169eacc |
| Git conflict between branches | Real `git init`/branch/merge: the merge conflicts, git refuses, both payloads survive; `check()` surfaces the conflicting id read-only; reconciliation is a human file edit plus a NEW correction event; every history stays reachable in `git log --all`. Journal-modified detection: `missing-event` (committed tx without event line) | `preserves both histories, detects reused ids, and resolves by a new event`; `detects a committed transaction whose event line disappeared` | 303c550 |

## Honest limitations

1. **Crashes are simulated at the protocol layer.** Tests interrupt the
   protocol between its durable steps (`commitTransactionUntil`), not the
   process at an arbitrary machine instruction, and there is no power-loss or
   kernel-crash testing. fsync of files and directories is issued, but what an
   ext4/APFS power failure actually retains is not proven here.
2. **Single local writer.** Concurrent writers are out of scope (ADR-0002
   default); base-hash verification turns concurrent divergent writes into
   preserved conflicts, but no multi-writer locking exists.
3. **The derived index is in-memory with a watermark file.** §11.3 proposes
   SQLite; M1 proves rebuildability instead. Nothing indexes more than a few
   thousand entities has been measured; §11.5 scale claims remain estimates.
4. **Importers are not implemented** (M2 per the M1 definition): identity
   ingestion exists as contracts and validation only.
5. **Agent-authored evidence**: every test was authored by the same agent that
   implemented the code. Blind review did not apply to this code (that
   discipline belongs to scientific checks, not to this milestone); the
   applicable verification was the test suite and native review availability
   (see below).

## Verdict on the §11.3 keep-this-default condition

The condition: "Mantener este default solo si M1 demuestra recuperación de los
escenarios y M0b no muestra coste de reconciliación desproporcionado."

All ten §11.3 recovery scenarios have specified, tested behavior with no
last-writer-wins path, and M0 round 2 recorded no reconciliation cost concern.
Verdict: **the recoverable-files default holds for M1** — cautiously, under
limitations 1–3. Revisit if crash-power testing or multi-writer needs appear
before the SQLite projection becomes necessary at observed scale.
