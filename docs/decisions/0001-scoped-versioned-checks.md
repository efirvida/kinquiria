# ADR-0001 — Scope checks to subjects, versions and procedures

**Date:** Acceptance recorded in the preimplementation design review; calendar date not recorded.
**Status:** Accepted (design intent only; not implemented or experimentally validated)
**Implementation (2026-10-24):** `packages/core/src/checks.ts`; revision-bound queries in `packages/ledger/src/engine.ts`; subagent reports that cannot say a global verdict in `packages/core/src/subagent.ts`.
**Supersedes:** —
**Related:** [ARCHITECTURE.md, design rules](../../ARCHITECTURE.md#design-rules); [ADR-0003](0003-incremental-validation-roadmap.md) (M0, the trial of this contract)

## Context

A locator can exist without entailing a claim. An invalid method can reproduce perfectly. Distinct agents can share an error. A global scientific `verified` label would conceal these distinctions and the effect of changed inputs.

## Decision

Record four distinct check dimensions: **locator validity, semantic support, execution reproduction, methodological assessment**. Each check binds subject/input revisions or hashes to a procedure, result, reviewer/tool identity, review exposure/profile, rationale, limitations and evidence. Results are `pass`, `fail`, `inconclusive`, `not_run`; no global scientific `verified` is derived from them.

Mechanical checks establish only their declared properties. Methodological review uses a domain profile and explicit uncertainty, not execution success as a proxy. A profile and reproduction tolerances must be fixed before comparison. Preserve counterevidence and simultaneous support/refutation. A changed dependency invalidates applicability of dependent checks to the new revision, not the historical record and not the claim's truth automatically.

Separate author/reviewer roles and contexts where feasible, recording exposure and possible shared errors. Different identities/model families do not establish independence. Exact executed code, dependencies/environment, inputs, outputs and review profile belong with computational artifacts; proposed code must be distinguishable from execution evidence.

## Amendment — declared claim scope and semantic-support judging (M0-lite round 2)

**Added after the first M0-lite run** (October 2026: one paper, nine diagnostic cases, 33 check records; verdict: revise). The first round produced three reviewer/author disagreements in 12 semantic judgments, each an undefined point rather than a reviewer error: a `mentions` link whose content contradicts the claim, semantic support of a computed output blending into method validity, and refutation hinging on an ambiguous term. This amendment freezes the rules before any round-2 output; it changes no already-recorded result.

**Decision (added):**

1. **Declared scope.** A claim may declare a `scope` — the single reading of an ambiguous term under which its evidence is judged (optional field on `ClaimRecord`, `packages/ledger`). Every evidence relation on that claim is judged against that one reading: a `refutes` link must contradict the claim under the declared scope, and support must support it under the declared scope. When no scope is declared, the plain text is the only reading; a reviewer must not silently substitute another. Declaring a scope after support/refutation exist does not retroactively change recorded judgments; it requires re-judging the affected evidence as new records.
2. **`mentions` must not conceal contradiction.** If a linked passage mentions the claim's subject but its content implies the opposite of the claim, the check outcome for that link is `fail` for semantic support, and a `refutes` link to the same locator must be recorded (or proposed). Subject overlap alone is not support.
3. **Computed outputs are judged on what they state.** Semantic support of a run output asks only whether the output states the asserted result, at the asserted place, with the asserted units/precision. Whether the computed quantity is physically or methodologically valid is `methodological-assessment`; whether the run reproduces is `execution-reproduction`. No dimension borrows another's verdict.
4. **Refutation requires contradiction, not difference.** A `refutes` relation needs content that contradicts the claim under the declared scope — not a different experiment, an unexplained number, or a neighboring claim.

For the M0-lite trial these rules were written as a reviewer procedure and frozen before any output of round 2. It adds two outcomes that the rules leave implicit: a claim whose plain text is ambiguous and declares no scope, and a passage that cannot be resolved, are both `inconclusive`, with a limitation that says why. The blind reviewer does not see the expected results.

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

Four dimensions impose reporting and interpretation costs. Domain expertise may be unavailable; correlated mistakes remain possible. A complete record is not a proof of truth. The declared scope shifts the ambiguity problem rather than solving it: a badly chosen scope can make refutation disappear by construction, so scopes must be written before evidence is judged and reviewed as part of the case design.

### Neutral

Accepted intent does not settle the serialization or UI. The skeleton in `packages/core` (`checks.ts`) and `packages/ledger` now follows this record: four dimensions, four outcomes, checks as first-class records and no derived global status. The usefulness of this contract and reviewer separation remains a hypothesis tested by M0, not a demonstrated property.

## Compliance

Implements preimplementation review S3, S4, S6 and S7. Replaces two ideas of the first design: one global status for a claim, and a mechanical check that settles more than the property it tests. It also states the limits of a reviewer: another context or another model is separation, not independence. Companion [ADR-0002](0002-recoverable-portable-ledger.md) addresses durable revision binding. All scientific M0 observations remain pending.

**Amendment (2026-12-26): what would show a claim false, and whether somebody looked.** A claim may say in one line what would show that it is false (`falsifiableBy`, "What would show that it is false?" in the window of a claim). It is part of the record: changing it makes a new version. A claim with nothing against it looked the same whether somebody had looked or not. A person can now record where they looked ("Record a search against it…"). It is kept beside the record, with the comments (`comments/<claim>.jsonl`): it is no check, no evidence, and nothing rests on it. With none, the claim says "none, nobody looked for it yet".
