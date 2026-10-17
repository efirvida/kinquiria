# M1 ledger integrity — durable, recoverable, identity-bound records

Objective: satisfy the `Ledger` contract in `packages/ledger/src/index.ts` with the recoverable
persistence protocol (ARCHITECTURE.md §11.3, ADR-0002), identity/version/idempotence contracts
(§22.2) and the recovery scenarios M1 must prove, before any capability enrichment.
Branch: `feat/m1-ledger-integrity` (from `main` @ `07583ef`); delivery: work-unit commits, no push
unless the user asks. Mirror: Engram `odd/m1-ledger-integrity/tasks`.

## Specs

- **S1 — Request.** User, verbatim: "continuamos con M1 (integridad del ledger)". Scope is the
  architecture's M1 definition: "M1 — integridad durable e identidad: corte mínimo de registros
  versionados, protocolo recuperable §11.3, checks por dimensión, linaje, impacto y salida legible
  sin Pi. Definir contratos de identidad interna/externa, versiones, idempotencia y merge/split
  reversible (§22.2), sin implementar todavía todos los importadores. Probar crashes, ediciones
  manuales, eventos faltantes/duplicados y conflictos Git antes de enriquecer capacidades."
- **S2 — Ledger contract surface.** Implement `Ledger` as declared in
  `packages/ledger/src/index.ts`: `append`, `checks(subject, revision?)`, `reindex`, `check`,
  `lineage(claimId)`, `impact(sourceId)`, `checkCoverage(questionId, dimension)`, `entityKinds`,
  `outcomes`. The index is never an authority; a non-empty `drift` array is a finding, not an error.
- **S3 — Recoverable write protocol (§11.3 / ADR-0002).** Writes go through a transaction with
  stable `transaction_id`/`event_id`: prepare (staging bytes + snapshot of prior content + hash
  manifest, durable before publishing), then atomic per-file replacements, then durable `commit`;
  derived index updated after commit with the commit watermark. Retries reuse the same IDs and are
  idempotent. Canonical revision hash is computed over canonical content excluding its own hash
  field; a byte hash is also stored to detect format changes. The canonicalization rule is
  versioned.
- **S4 — Recovery scenarios M1 must prove (§11.3 table).** Each has specified recovery, tested:
  crash before prepare durable (staging not admitted); crash between prepare and replacements;
  crash mid multi-file replacement; crash after replacements before commit (not auto-admitted);
  crash after commit before index update (replay from watermark); truncated/missing JSONL line
  (isolate, preserve bytes, traceable recovery, block dependents if unrecoverable); duplicate
  event (same ID+bytes → idempotent replay; same ID different payload → conflict, never
  timestamp-picked); manual edit without event (hash drift detected, both revisions preserved,
  explicit import as new revision); missing file / event without snapshot (restore from snapshot
  or declare unrecoverable); Git merge conflict (both histories preserved, reused/missing IDs and
  journal modifications detected, no last-writer-wins, one human decision surfaced).
- **S5 — Identity and version contracts (§22.2.1).** Stable internal IDs separate from external
  identifiers (DOI/ORCID/citekey are provenance-carrying assertions, not primary keys); explicit
  version relations; idempotence: re-admitting the same input does not inflate canonical counts.
  Merge/split reversible as new events with mapping and reason; links, locators, versions and
  checks are never silently moved or inherited. Contracts and types in M1; importer implementation
  stays out (M2).
- **S6 — Checks, lineage, impact, coverage (§12.2, ADR-0001).** Checks bind subject + revision; a
  changed input makes dependent checks inapplicable to the new revision without deleting history.
  `lineage` walks the recorded derivation chain; `impact` lists what needs reassessment if a source
  is retracted; `checkCoverage` is outcome counts per dimension, `not_run` for unchecked subjects.
- **S7 — Readable output without Pi.** Minimal export of files, events and revisions that is
  interpretable without a Pi session (§12.2 "Salida legible"). Format: already-readable files plus
  a documented export; RO-Crate stays out.
- **S8 — Honest evidence.** Crash-scenario tests simulate interruptions at the protocol layer on
  the supported local filesystem; the report states that real power-loss/fsync guarantees are not
  proven beyond what the tests exercise. No claim of cross-file atomicity. Git-conflict recovery
  is tested on real temporary repositories.

## Tasks

- **T1** | S2,S3,S5 | inline, test-first | done | commit `b66d8ba` — `transactions.ts`: canonical JSON `canonical-json.v1`, `revisionHash` (excludes own hash fields), `RevisionRecord`, transaction envelope (prepare/commit/abort, base revisions, per-file changes, path safety), `ExternalIdAssertion`; ledger 19/19, core 45/45 unchanged, root typecheck/biome/diff-check exit 0. Slice boundary note: 570 authored lines in this commit (single contract unit; delivery strategy = per-task slices, boundary recorded here)
- **T2** | S3 | inline, test-first | done | commit `9acb058` — `engine.ts`: `FileLedger` full protocol (base verification/conflict, staging + snapshots + durable prepare, atomic publish, canonical event line, durable commit, revisions by hash, idempotent retries, watermark), `commitTransactionUntil` fault hook for T3; ledger 32/32 (13 new), core 45/45, root typecheck/biome/diff-check exit 0. Slice boundary note: 822 authored lines in this commit (protocol + its tests are one unit)
- **T3** | S3,S4 | inline, test-first | done | commit `169eacc` — `check()` 6 drift kinds + unadmitted-staging, `recoverInterrupted()` (prepare/publish/event/commit windows, step-idempotent, manifest-verified), `repairTruncatedTail()` quarantine, `restoreFromSnapshot()`; ledger 45/45 (13 new), core 45/45. Slice boundary note: cumulative ~2177 authored lines in 3 commits since origin/main; slices stay per-task as authorized under the feature's per-task delivery strategy
- **T4** | S2,S4 | inline, test-first | done | commit `2845579` — `reindex()` in-memory projection (committed txs in mtime order, valid unique events, drift as bounded diagnosis, watermark refresh), `indexedEntity`/`indexedEntities`/`indexedEvents`; ledger 52/52 (7 new), core 45/45, root typecheck/biome/diff-check exit 0
- **T5** | S6 | inline, test-first | done | commit `69844f9` — `checks()` with revision binding (history vs applicable; identity = byte hash of exact stored bytes), `lineage()`, `impact()`, `checkCoverage()` (denominator semantics, not_run for unchecked subjects); ledger 59/59 (7 new), core 45/45, root typecheck/biome/diff-check exit 0
- **T6** | S5 | inline, test-first (writer delegated, fell back) | done | commit `96d06dd` — `identity.ts`: `IdentityEvent` (reversible merge/split with mapping/reason/actor/base revisions; subject-among-sources rejected), `validateInternalId` (internal ID = primary key), `ReAdmissionReceipt` (replay never inflates counts); ledger 68/68 (9 new), core 45/45, root typecheck/biome/diff-check exit 0
- **T7** | S4,S8 | inline, test-first | done | commit `303c550` — real git temp-repo integration: merge conflict leaves both payloads, `check()` surfaces event-id-conflict read-only, operator resolution = file edit + NEW correction event, all histories reachable via `git log --all`; new `missing-event` drift kind (committed tx without event line); ledger 71/71 (2 new), core 45/45, root typecheck/biome/diff-check exit 0
- **T8** | S7 | inline, test-first | done | commit `c8eb602` — `exportReadable()`: entity files + events.jsonl + journal + revisions + watermark + README.txt (plain-prose layout/invariants) + sha256 manifest; round-trip test reopens the export with a fresh FileLedger (reindex/check/lineage); packages/ledger/README.md documents layout, protocol, recovery, queries, identity, export; ledger 72/72, core 45/45, root typecheck/biome/diff-check exit 0
- **T9** | S1,S8 | inline | done | commit `bdf1f39` — `experiments/m1-integrity/report.md`: all ten §11.3 scenarios mapped to behavior/tests/commits; limitations stated (protocol-layer crash simulation, single writer, in-memory index, no importers, agent-authored evidence); verdict: recoverable-files default holds for M1. Also completes the `Ledger` surface (`entityKinds`, `outcomes`) with contract pin; ledger 73/73, core 45/45, root typecheck/biome/diff-check exit 0

## Log

- **L1 — Request:** "leé el contexto de memoria del proyecto (odd/m0-dogfood/tasks) y el handoff, reconciliá con git y continuamos con M1 (integridad del ledger)". M0 verified complete (T0–T12, verdict cautious continuation) and merged to `main` via PR #46 (rebase hashes: `07583ef` tip). Branch content identical to `main` (`git diff main` empty). Untracked leftovers: `.codegraph/` (pre-existing, left alone) and `experiments/m0-r2/extraction/` (6 run-record JSONs, 28K, hashes+counts only, no full text — M0 round-2 extraction evidence not committed in round 2).
- **L2 — Baseline:** `pnpm typecheck` exit 0, `pnpm test` exit 0 (core 45/45 + ledger 1/1), `biome ci` exit 0 on `main` @ `07583ef`. Branch `feat/m1-ledger-integrity` created from that commit.
- **L3 — T1 evidence:** RED: `pnpm test` in packages/ledger failed to compile (`Cannot find module './transactions.js'`). GREEN: ledger 19/19 (canonical JSON order/whitespace independence, hash excludes own fields, sha256 form; revision/transaction/external-id validation accept + reject paths; safe-path rejection), core 45/45 unchanged, root typecheck/test/biome/diff-check exit 0. Mid-task corrections: replaced Bun.CryptoHasher with node:crypto createHash; fixed noUncheckedIndexedAccess and biome findings (organizeImports, useIterableCallbackReturn). Commit b66d8ba, 570 authored lines.
- **L4 — T2 evidence:** RED: `Cannot find module './engine.js'`. GREEN: ledger 32/32 (end-to-end create admission, invalid envelope rejected untouched, staged/live base divergence conflicts, missing replace target, idempotent retry, same-id different payload conflict, prior-bytes snapshot retention, watermark only on commit, event-only append, duplicate event id conflict/identical replay). Mid-task fixes: canonical JSON for event lines and replay comparison; revision retention copies from the live path after rename; test fixtures create the claims dir. Commit 9acb058, 822 authored lines.
- **L5 — T3 evidence:** RED: `recoverInterrupted does not exist on FileLedger`. GREEN: ledger 45/45 (5 crash-window recovery tests via commitTransactionUntil + 8 drift tests). Recovery completes from retained staging at each interruption window without duplicating events or files; tampered staging → conflict-preserved, nothing admitted; orphan staging → not-admitted diagnostic + unadmitted-staging finding. Manual edit → content-hash-mismatch with both versions surviving, then explicit re-import admitted and drift returns to empty. Truncated tail → quarantined bytes verbatim, valid segment untouched. Mid-task fixes: stopAfter extended past prepare; snapshot paths resolved under ledger/; latest-committed-per-path ordered by journal mtime (name order lied); manual-edit fixture content kept valid JSON. Commit 169eacc, ~805 authored lines.
- **L6 — T4 evidence:** RED: `reindex does not exist on FileLedger`. GREEN: ledger 52/52 (rebuild counts + latest admitted revision per path, prepared transactions excluded, truncated lines refused with problems, drifted live bytes never indexed, missing-file problem, watermark refresh, empty ledger). Idempotency verified (second rebuild equal counts/problems). Commit 2845579, ~440 authored lines.
- **L7 — T5 evidence:** RED: `checks does not exist on FileLedger`. GREEN: ledger 59/59 (history vs revision-scoped, staleness drops an applicable check while history keeps it, lineage walk, impact across claims/artifacts/questions, coverage with not_run, empty question). Mid-task fix: unified revision identity on the byte hash after canonical/byte hash mixing made applicability checks disagree. Commit 69844f9, ~485 authored lines.
- **L8 — T6 evidence + delegation incident:** RED: `Cannot find module './identity.js'`. GREEN: ledger 68/68 (valid merge/split, each rejection rule, internal-id format, compile-pinned receipt). Two `gentle-ai-worker` launches failed at model level ("assistant reported an error", no output); work continued inline per the M0-r2 precedent. Commit 96d06dd, ~290 authored lines.
- **L9 — T7 evidence:** GREEN: ledger 71/71. Debug lesson: earlier grep-based debugging hid multi-line JSON and suggested phantom "empty conflict sections"; a full byte dump of the conflicted tree showed git/ledger behavior was correct and the test's resolution step was incomplete (markers never written out; repairTruncatedTail rightly refuses mid-file corruption). Human resolution rewritten as explicit file edit + new correction event. Commit 303c550, ~330 authored lines.
- **L10 — T8 evidence:** RED: `exportReadable does not exist`. GREEN: ledger 72/72 (README content, manifest hash match, round-trip reopen with clean drift). Commit c8eb602, ~290 authored lines.
- **L11 — T9 evidence:** all checks green at report time; commit bdf1f39, ~180 authored lines (report + 2 constants + pin test). Feature complete: T1–T9 done, no pending tasks.
