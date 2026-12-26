# ADR-0002 — Make the portable ledger recoverable

**Date:** Acceptance recorded in the preimplementation design review; calendar date not recorded.
**Status:** Accepted (design intent only; not an implemented durability guarantee)
**Implementation (2026-10-24):** `packages/ledger/src` (transactions, journal, recovery, drift, exclusive writer lock, derived index).
**Supersedes:** —
**Related:** [ARCHITECTURE.md, the ledger](../../ARCHITECTURE.md#the-ledger); [ADR-0001](0001-scoped-versioned-checks.md)

## Context

Readable entity files, event history and a derived index are valuable for survival beyond a tool or session. They also create a consistency problem: an entity replacement and an event append are not one atomic write. Manual edits and crashes must not silently rewrite provenance or bless stale checks.

## Decision

Adopt **readable entity files + append-only events + a rebuildable index** as the reversible persistence default. Entity files represent content; events retain accepted operations/derivations. Neither store may silently override evidence of disagreement. The index is disposable, never an independent authority.

Require a recoverable operation protocol before calling M1 complete:

1. Validate an operation's stable identity, intended entity changes, expected base revisions/hashes, derivation and authorization. Preserve prior content needed for recovery.
2. Durably record a recoverable intent with before/after identities and enough retained material to finish or diagnose interruption; stage entity content before publishing it. Exact filesystem mechanics remain an implementation decision to test.
3. Publish validated entity changes and append a completion event tied to the same operation identity. Until reconciliation confirms the complete operation, do not expose it as accepted/check-current in the index.
4. Update the derived index only from reconciled durable state. Recovery compares intents, completion events and actual file hashes; retries must be idempotent. A conflict must preserve evidence rather than use last-writer-wins.

This is a required design protocol, **not a claim of cross-file atomicity or tested crash safety**. A serialized local writer is the initial default; multi-writer simultaneous collaboration is deferred. M1 must demonstrate the actual durability assumptions on the supported filesystem.

| Case | Required recovery behavior |
| --- | --- |
| Crash before publication, or between entity/event writes | Identify incomplete operation; finish only from validated retained content and matching base, otherwise surface unresolved recovery; never invent success |
| Manual entity edit | Detect hash/revision drift; retain the edited content and previous provenance; require explicit validation/promotion as a new revision, not silent historical attribution |
| Duplicate event/retry | Recognize the same operation identity; avoid duplicate application; conflicting payloads under one identity are a conflict |
| Missing event or missing entity | Flag incomplete provenance/state; reconstruct only from retained, validated material; otherwise report unrecoverable missing evidence |
| Rebuildable index lost/stale | Reconcile files and events first, then rebuild; report gaps and conflicts rather than indexing them as accepted facts |
| Conflicting revisions, interrupted multi-entity operation | Preserve alternatives and operation boundaries; block affected acceptance until explicit reconciliation, never last-writer-wins |

Checks bind revisions as in ADR-0001. Recovered or manually edited content does not inherit old passing checks. Dependency invalidation requests reassessment, not automatic falsity.

Temporary-to-durable promotion is explicit and retains origin, hashes and permissions. Pi is the first host, but portable records must be interpretable without a session log. Artifact packages retain exact executed code, dependencies/environment, inputs/outputs and review profile; session references are supplementary.

## Options considered

### Option A — Database as sole authority

- **Pros:** Mature transactions and constraints.
- **Cons:** Human-readable portability requires a separate export/recovery path.
- **Rejected because:** The initial design prioritizes directly inspectable durable files. Revisit if file recovery cost outweighs that benefit.

### Option B — Files/events with explicit recovery (selected)

- **Pros:** Portable content and inspectable history with a replaceable index.
- **Cons:** Reconciliation, retained versions and crash testing are substantial work.
- **Rejected because:** Not rejected; selected conditionally on M1 integrity evidence.

### Option C — Best-effort dual writes / last-writer-wins

- **Pros:** Minimal machinery.
- **Cons:** Can lose history or silently accept partial writes and conflicting edits.
- **Rejected because:** Violates the intended provenance contract.

## Consequences

### Positive

Research records can outlive Pi and remain inspectable. Inconsistency becomes visible rather than silently authoritative.

### Negative

Recovery metadata, retained content, reconciliation and conflict handling cost storage and operator attention. Some missing evidence cannot be reconstructed. Filesystem behavior limits durability; a prose protocol alone cannot guarantee it.

### Neutral

Journal layout, locking, atomic publication mechanisms and index technology remain unresolved implementation defaults, to be fixed and tested in M1. Existing skeleton types/schemas are not yet aligned normative implementation. Reconsider this persistence default if interrupted-write/manual-edit exercises fail or maintenance cost is unacceptable.

## Compliance

Implements review S3–S5 and S7; refines the first design in three points: consistency when an entity file and an event are both written, the promotion of a claim, and conflicts, where both sides are kept. M1 must preserve crash/manual-edit/duplicate/missing/conflict evidence and demonstrate reconstruction before durable integrity is claimed.
