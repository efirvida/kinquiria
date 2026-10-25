# ADR-0003 — Validate the thesis before expanding capabilities

**Date:** Acceptance recorded in the preimplementation design review; calendar date not recorded.
**Status:** Accepted (planning intent; all scientific validation pending)
**Supersedes:** —
**Related:** [ARCHITECTURE.md](../../ARCHITECTURE.md) §19, §20.1, §21.5; [M0 protocol](../../odd/tasks/srh-m0-spike.md)

## Context

A broad architecture can accumulate machinery before demonstrating usefulness. A three-claim locator probe cannot distinguish semantic or methodological errors, correlated review mistakes or lifecycle costs. Documentation scenarios are not experimental validation.

## Decision

Use the following incremental sequence for a researcher auditing claims in an existing paper and local analysis:

| Milestone | Purpose |
| --- | --- |
| M0a | Guarantee contract |
| M0b | Dogfood falsification on one real paper |
| M1 | Minimum identity/idempotence contracts + durable integrity |
| M2 | Bibliographic imports/resolution/graph queries + native tables + bounded formula-to-LaTeX case |
| M3 | One calibrated chart → table → local-analysis chain |
| M4 | Handoff/reuse |
| M5 | Demand-driven extensions + remote compute |
| M6 | Traceable writing |

M0a freezes four scoped check dimensions, human references and uncertainty rules before system outputs. M0b dogfoods that contract on one real paper with nine frozen cases: two valid controls plus false locator, non-entailing citation, reproducible invalid method, changed version, simultaneous support/refutation, overinterpreted null result and a real claim on a two-column page. The researcher freezes references before check outputs and logs time per activity. Retain scripts, materials, environments, results and failed iterations.

**Amendment (2026-10-15, [m0-dogfood](../../odd/tasks/m0-dogfood.md)):** the earlier M0b (12 cases, blind/exposed review, equal-output manual/system comparison) needed several operators and a system that does not exist before M1, so it could not be run. It is deferred until after M1, not dropped; its design remains in git history (`24e6052`).

Freeze utility judgments, required output quality, budgets and failure/abstention conditions prospectively. Avoid unsupported numeric speed thresholds. Issue explicit **go/revise/no-go**; go permits cautious M1 work only, never a population reliability claim. All observations remain pending.

**Extraction/identity refinement (2026-10-15):** [ADR-0004](0004-local-first-scientific-extraction.md) and [ADR-0005](0005-canonical-bibliographic-ingestion.md) refine later gates without replacing the original M0 protocol or its 12 pending cases. M1 must establish stable internal identities, idempotent canonical counts/edges, revision binding and conflict-preserving admission alongside recovery. M2 exercises the shared normalize–resolve ingestion pipeline, indexed citation queries distinct from EvidenceLinks, one native table with raw cells/headers/spans/units and one bounded equation transcription with separate raw/normalized LaTeX. M3 retains chart calibration, scales, series, uncertainty and the exact downstream local execution record, costs and declared reproduction tolerances; this does not establish methodological validity. M4 handoff must preserve these records without the originating session. M6 writing must trace assertions, numbers and figures to scoped evidence and artifacts.

All added acceptance examples are prospective, not scientific observations or tests run. Use original structured data before heuristics, local OCR/specialist ML, bounded human help and authorized cropped vision. Local inference still costs compute and may be nondeterministic. No backend comparison or installation is authorized by this roadmap.

Defer broad connectors, specialized viewers, multi-backend execution, sophisticated memory/vector search and simultaneous collaboration. Revisit them only for demonstrated workflow needs after the preceding integrity and reuse gates. Reuse laboratory tools rather than rebuilding them. M5 broader extraction backends and remote execution require demonstrated demand, explicit file/network/secret/resource authorization, budget limits and execution provenance.

Portable lineage and scoped uncertainty are design commitments. Pi first, readable-file persistence and local-first execution are reversible defaults. Net utility, reviewer-separation benefits and portability in actual handoff are hypotheses. Reconsider defaults on failed recovery/handoff exercises or demonstrated user needs; revise the thesis on unacceptable full cost or persistent misleading guarantees.

## Options considered

### Option A — Broad implementation before evaluation

- **Pros:** Quickly presents a large capability surface.
- **Cons:** Raises sunk cost and makes negative evidence harder to act on.
- **Rejected because:** The load-bearing utility and guarantee hypotheses remain untested.

### Option B — Three-claim locator/status probe

- **Pros:** Cheap and concrete.
- **Cons:** Tests location, not entailment/method; ignores full costs and reviewer correlation.
- **Rejected because:** Cannot justify the proposed scientific assurances or expansion.

### Option C — Contract and diagnostic falsification first (selected)

- **Pros:** Exposes misleading guarantees and permits a defensible no-go before expansion.
- **Cons:** Requires human reference work and careful cost accounting; a small selected set cannot estimate reliability.
- **Rejected because:** Not rejected; selected with explicit limits on inference.

## Consequences

### Positive

Negative evidence can stop or reshape the design cheaply. Each later milestone has a narrow observable purpose.

### Negative

Reference preparation and lifecycle comparison consume researcher time. Delayed connectors/remote compute reduce early breadth. Limited cases cannot establish broad scientific reliability even if all behave as intended.

### Neutral

Accepted roadmap intent is not implementation completion. The skeleton contracts follow ADR-0001 and ADR-0006. Public Claude Science descriptions inform artifact provenance, incremental review, iteration records and tool reuse, not competitor absence or superiority claims; sources and boundaries are listed in the [README comparison](../../README.md#comparison-lessons-from-claude-science).

## Compliance

Implements review S2, S5–S8 and incorporates the contracts in [ADR-0001](0001-scoped-versioned-checks.md) and [ADR-0002](0002-recoverable-portable-ledger.md). Revises architecture §19 scenario interpretation and §21.5 implementation order; §20.1 defaults require reconsideration triggers rather than a claim that all uncertainty is closed.
