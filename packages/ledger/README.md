# @gentle-science/ledger

The epistemic substrate: a durable, recoverable research ledger on plain files
(ARCHITECTURE.md §11.3, ADR-0002).

## Layout (per ledger root)

    entities (<kind-dir>/<ID>.json)   current content; entity files are the readable authority
    ledger/events.jsonl               append-only history, one canonical JSON event per line
    ledger/journal/<tx>.<phase>.json  durable prepare/commit/abort phase records
    ledger/staging/<tx>/              staged bytes, durable before publish
    ledger/snapshots/<tx>/            prior bytes retained for recovery
    ledger/revisions/<aa>/<hash>.json exact admitted revision bytes, by content hash
    ledger/index/watermark.json       last committed transaction — a hint, never an authority

## Write protocol

Every write is a transaction (`transactionId` stable, retries idempotent):
validate envelopes and declared base hashes → stage bytes + snapshot prior
bytes + durable `prepare` → publish by atomic rename → durable event line →
durable `commit`. Only a durable commit admits a revision. Interruption at any
window is recovered from retained material by `recoverInterrupted(txId)`; a
conflict (diverged staging, edited bases, foreign live bytes) is preserved,
never overwritten, never resolved by timestamp.

## Inspection and recovery

- `check()` — drift detection, read-only: content-hash mismatches (manual
  edits, both versions preserved), missing files, entity files without
  events, unparseable/truncated event lines, event ids with conflicting
  payloads, committed transactions whose event line disappeared.
- `repairTruncatedTail()` — quarantine damaged event-log tail bytes, repair to
  the last valid segment (refuses mid-journal corruption).
- `restoreFromSnapshot(txId, path)` — restore exact prior bytes.
- `reindex()` — rebuild the in-memory index from committed state only.

## Queries

`checks(subject, revision?)` (revision-bound, staleness-aware), `lineage`,
`impact`, `checkCoverage` — a denominator of outcomes per dimension, never a
verdict. There is no global `verified` (ADR-0001).

`lineage(claim)` returns the claim's derivation nodes, then one node per
admitted evidence link (by id) with its relation, target, locator (including
the `page`) and qualifier, so the walk ends at the page; a link whose live file
drifted from its admitted revision is skipped and left to `check()` to report.

## Identity

Internal IDs (`C-0001`) are the primary key; DOI/ORCID/citekeys are
provenance-carrying assertions (§22.2.1). Merges and splits are new
`IdentityEvent`s with explicit mapping; links, locators, versions, assets and
checks are never silently moved or inherited (§22.2.2).

## Handoff

`buildHandoff(ledger)` / `renderHandoffMarkdown(h)` give a deterministic, timestamp-free
resume report: integrity (drift/conflicts first), per-question open/failed checks
(`not_run`, `inconclusive`, `stale`, `fail`) with coverage counts, alternative
branches (`decision` entities grouped by `base`, discarded ones kept) and explicit
limits. It also lists every claim (with or without a question) with its links,
qualifiers and current-revision checks, runs with no compute status as "recorded"
(never failed), and the check dimensions never run on any subject. It is a reading of recorded checks, never a verdict. Verified on an
`exportReadable` copy reopened by a fresh `FileLedger`; not on a second host.

## Portable export

`exportReadable(target)` writes a self-describing package (entity files,
event log, journal, revisions, hashed manifest, README) that a fresh ledger
reopens directly — no Pi session required.
