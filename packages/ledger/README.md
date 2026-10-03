# @gentle-science/ledger

The research ledger: append-only events, a rebuildable derived index, derived verification status, drift detection and lineage queries.

## Status

**Contracts only. Not implemented.** Milestone **M1** delivers this package, and its exit criterion is binary: *you rebuild the index from files and detect a deliberately corrupted file*.

`src/index.ts` declares the public surface as types so that M1 has a contract to satisfy and so capability packages can be written against a stable interface. There is no stub implementation on purpose — a plausible-looking stub is worse than nothing, because it makes the milestone look closer than it is.

## Invariants

These come from [`ARCHITECTURE.md`](../../ARCHITECTURE.md) and are not negotiable:

| Invariant | Section |
|---|---|
| Markdown is authoritative for entity *content*; the event log is authoritative for *derivations*; the index is derived and rebuildable | §11.3 |
| Verification status is **derived**, never asserted | §12.3, §24.4 |
| The **mechanical oracle gates**; the model review only informs | §7.4 |
| Events are immutable — a correction is a new event, never an edit | §11.3 |
| Last-writer-wins is forbidden; conflicts preserve both sides | §20.1 (OQ1) |
| A `Run` without an `env_digest` is `unreproducible` by construction | §15.3 |

## What M1 must not do

- Not require a heavy dependency on its import path: no model, no network client, no LLM SDK (§23.3, rule R2 and the predecessor's failure mode).
- Not resolve drift automatically. It reports and surfaces one human decision.
- Not treat a missing verification activity as a passing check. Absence is `unverified`, and that is the honest default.
