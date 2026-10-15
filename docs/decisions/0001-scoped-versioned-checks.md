# ADR-0001 — Scope checks to subjects, versions and procedures

**Date:** Acceptance recorded in the preimplementation design review; calendar date not recorded.
**Status:** Accepted (design intent only; not implemented or experimentally validated)
**Supersedes:** —
**Related:** [ARCHITECTURE.md](../../ARCHITECTURE.md) §7.4, §12, §17, §24; [M0 protocol](../../odd/tasks/srh-m0-spike.md)

## Context

A locator can exist without entailing a claim. An invalid method can reproduce perfectly. Distinct agents can share an error. A global scientific `verified` label would conceal these distinctions and the effect of changed inputs.

## Decision

Record four distinct check dimensions: **locator validity, semantic support, execution reproduction, methodological assessment**. Each check binds subject/input revisions or hashes to a procedure, result, reviewer/tool identity, review exposure/profile, rationale, limitations and evidence. Results are `pass`, `fail`, `inconclusive`, `not_run`; no global scientific `verified` is derived from them.

Mechanical checks establish only their declared properties. Methodological review uses a domain profile and explicit uncertainty, not execution success as a proxy. A profile and reproduction tolerances must be fixed before comparison. Preserve counterevidence and simultaneous support/refutation. A changed dependency invalidates applicability of dependent checks to the new revision, not the historical record and not the claim's truth automatically.

Separate author/reviewer roles and contexts where feasible, recording exposure and possible shared errors. Different identities/model families do not establish independence. Exact executed code, dependencies/environment, inputs, outputs and review profile belong with computational artifacts; proposed code must be distinguishable from execution evidence.

## Options considered

### Option A — Global derived scientific status

- **Pros:** Simple summary and apparent gate.
- **Cons:** Conflates presence, entailment, reproduction and validity; encourages unsupported assurance.
- **Rejected because:** A reproducible wrong method or shared reviewer error can satisfy the superficial gate.

### Option B — Version-bound multidimensional records (selected)

- **Pros:** Makes scope, missing checks, conflicts and stale dependencies inspectable.
- **Cons:** More records and a more demanding user interface; judgments remain fallible.
- **Rejected because:** Not rejected; selected despite the additional complexity.

### Option C — Free-form review prose only

- **Pros:** Flexible and cheap to begin.
- **Cons:** Scope and invalidation are difficult to query consistently.
- **Rejected because:** Does not provide the intended lineage/impact contract.

## Consequences

### Positive

Failures and abstentions can coexist with passing mechanical checks without implying scientific certainty. Revision-bound impact queries become meaningful.

### Negative

Four dimensions impose reporting and interpretation costs. Domain expertise may be unavailable; correlated mistakes remain possible. A complete record is not a proof of truth.

### Neutral

Accepted intent does not settle the serialization or UI. The skeleton in `packages/core` (`checks.ts`) and `packages/ledger` now follows this record: four dimensions, four outcomes, checks as first-class records and no derived global status. The usefulness of this contract and reviewer separation remains a hypothesis tested by M0, not a demonstrated property.

## Compliance

Implements preimplementation review S3, S4, S6 and S7. Revises the global-status and mechanical-oracle implications in architecture §7.4, §12 and §24, with reviewer limitations in §17. Companion [ADR-0002](0002-recoverable-portable-ledger.md) addresses durable revision binding. All scientific M0 observations remain pending.
