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
durable `commit`. Acceptance requires a matching intent, durable commit and
unique completion payload, not merely the presence of a commit file. Interruption at any
window is recovered from retained material by `recoverInterrupted(txId)`; a
conflict (diverged staging, edited bases, foreign live bytes) is preserved,
never overwritten, never resolved by timestamp. Recovery records it once as a
`conflict` event (`conflict:<txId>`, outcome `blocked`) naming the touched
entities; the record admits and resolves nothing.

Recovery validates retained bytes against the declared byte and canonical hashes
before publication, events or counters change. It distinguishes an already
published new revision from a still-unpublished base; valid publish-window
recovery does not reapply fresh-create checks.

`check()` and `reindex()` share reconciliation and dependency ordering. Durable
base hashes/revision dependencies order replacements; completion-log position
orders independent operations and explicit external-base imports. File mtimes
and wall-clock timestamps are not authorities. An external base cannot depend
on a future return to the same bytes. Deletes without the optional base hash
consume the preceding occurrence on their path, so repeated delete/recreate
cycles remain distinct. Missing, conflicting or duplicate
conflicting completion payloads block the affected operation and its revision
dependents; incompatible branches remain preserved and unaccepted. Identical
completion duplicates collapse to one indexed event. Rebuild counters describe
reconciled entity transactions and unique accepted events, not all journal files.

Event-only append records retain their existing compact format. An identical
retry finishes a pending commit without duplicating its event; conflicting
payloads are rejected without writes. Recovery can finish from a unique valid
retained event. Before that event exists, the old prepare contains only an ID,
so recovery reports unresolved evidence and an explicit append retry supplies
the payload. Legacy events with no prepare remain readable; no new fields or
history migration are required.

These guarantees assume a serialized local caller. They do not establish
concurrent-writer exclusion or power-loss safety.

## Supplied claim drafts (library boundary)

`DraftClaims` stages one supplied `ClaimRecord` and `EvidenceLinkRecord` at
`claims/draft/<claim-id>.json`. It does not extract text or call an LLM. Staging
captures the currently admitted evidence-target revision and returns a draft
with `subject` (the exact evidence-link byte revision) and `target` references.
`inspect(claimId)` reopens the retained claim, evidence, and promotion problems.
Restaging the same claim replaces its candidate; earlier checks on changed
locators no longer match. Invalid locators remain inspectable drafts.

```ts
const drafts = new DraftClaims(ledger);
const draft = await drafts.stage(suppliedClaim, suppliedEvidence);
// The caller runs a locator procedure on draft.subject and pins draft.target
// in check.inputs. No check outcome is invented by this library.
const result = await drafts.promote(draft.claim.id, check, {
  transactionId: "promote-C-1", ts: "2026-10-18T12:00:00Z", agent: { id: "researcher" },
});
// !result.accepted: result.problems and drafts.inspect(id).problems explain why.
```

Promotion requires a structurally valid locator and check, dimension
`locator-validity`, outcome `pass`, matching evidence-link identity/revision,
and the pinned target plus every check input still present at its admitted
revision. The actual evidence target must match the pinned target's kind and ID;
editing the evidence cannot reuse another target's current pin, even with a fresh
matching subject hash. Missing/stale dependencies or ledger integrity findings block admission.
A semantic pass is insufficient. Wrong page (`fail`) and wrong number/paper
(`inconclusive` when the quote is found nowhere) remain drafts: extractor
blindness is not evidence of absence (ADR-0006).

Only after these gates does `commitTransaction()` admit the claim, evidence
link, and supplied check together with one derivation event. Rejections retain
visible problems without changing admitted entities or events. The draft is
retained after success as well. This is not a CLI, extraction backend, capability,
or a restriction on existing direct ledger APIs; it adds no concurrency protocol.

`check()` excludes only recognizable candidate envelopes directly under
`claims/draft/*.json` from unjournaled-entity diagnostics. Other files there
remain diagnosable, and admitted paths retain all integrity checks.

## One writer at a time

Every write (`append`, `commitTransaction`, `recoverInterrupted`,
`restoreFromSnapshot`, `repairTruncatedTail`) takes `ledger/writer.lock` with an
exclusive create and removes it when it returns. While another writer holds it,
the write is refused with one problem naming the holder, and nothing is written.
A lock left by a dead process on this host is reported as stale, never taken
over: confirm no writer runs, remove the file, then recover pending transactions.
A lock from another host is refused because its liveness cannot be checked.
Readers (`check`, `reindex`, queries, export) take no lock. Limits: one host and
a local filesystem; exclusive create on network filesystems is not tested.

## Retraction

`retractSource(id, { reason, agent })` appends one `retraction` event,
`retraction:source:<id>`, with the reason in its note; a second call records
nothing, and an empty reason is refused. No entity file changes. `stale()` then
lists, to a fixed point, the claims, artifacts and questions that trace to a
retracted source, each with the sources it traces to (`because`). It means
"reassess", never "false". `impact(id)` stays direct-only.

## Inspection and recovery

- `check()` — drift detection, read-only: content-hash mismatches (manual
  edits, both versions preserved), missing files, entity files without
  events, unparseable/truncated event lines, event ids with conflicting
  payloads, committed transactions whose event line disappeared. A
  `content-hash-mismatch` carries `admittedByteHash`; `describeDrift(root, report)` /
  `lineDiff(admitted, live)` turn it into a capped line diff against the bytes kept under
  `ledger/revisions/` (or say they are not available).
- `repairTruncatedTail()` — quarantine damaged event-log tail bytes, repair to
  the last valid segment (refuses mid-journal corruption).
- `restoreFromSnapshot(txId, path)` — restore exact prior bytes.
- `reindex()` — rebuild the in-memory index from committed state only.
- `indexSnapshot()` — canonical JSON of the derived index (entities by path,
  events by id, no `builtAt`). Deleting `ledger/index` and reindexing, or
  reindexing twice, reproduces it and `watermark.json` byte for byte:
  `updatedAt` is the `ts` of the last committed transaction's event (`""`
  when none), never the wall clock. Permuting `events.jsonl` lines does not
  change the entities when hash dependencies order the history; a recreate after
  a delete has no hash link, so a permuted log reports a conflict instead.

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
(never failed), and the check dimensions never run on any subject. A Statements section derives,
per claim, `statable` (a supporting link with passing locator-validity and semantic-support
checks on its current revision, no refuting link; stated with its scope and declared
limitations), `contested` or `do not state`, with the reason; every claim is `do not state`
while integrity is not ok. Checks show their `evidence` pointer, the optional `evidenceItem` they correspond to
inside that file (or "item: none recorded"), and whether the file is in the record. A
`limits` link states the claim it limits, the passage, page, who declared it and the
optional `qualifier.note`; sources list DOI and asset hashes (`buildHandoff(ledger, { libraryRoot })`, default
`<ledger>/library`). It is a reading of recorded checks, never a verdict. Verified on an
`exportReadable` copy reopened by a fresh `FileLedger`; not on a second host.

## Portable export

`exportReadable(target, { evidenceRoot })` writes a self-describing package (entity files,
event log, journal, revisions, hashed manifest, README) that a fresh ledger
reopens directly — no Pi session required. Files that checks point to (`evidence`) are copied
under `evidence/<path>` from `evidenceRoot`, or reported `absent`, `refused` (absolute or
escaping) or `unresolved` (no root given), in the result and `manifest.json`. Source PDFs are
never copied. Manifest hashes are of raw bytes.
