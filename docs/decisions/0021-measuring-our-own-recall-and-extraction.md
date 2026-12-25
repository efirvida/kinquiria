# ADR-0021 — Measuring our own recall and extraction, with cost, on frozen sets

**Date:** 2026-10-26
**Status:** Accepted (intent, 2026-12-10, acceptance review; built in part). History: Proposed (no spike run)
**Implementation:** decisions 1 and 4, for searches written by hand: `experiments/discover-recall/` (2026-12-25). Not built: searches made by the agent, extraction (decision 2), model cost (decision 3), three reviews of the owner's field (decision 7).
**Supersedes:** —
**Related:** [ADR-0007](0007-grounded-retrieval.md); [ADR-0008](0008-external-discovery-connector.md); [ADR-0018](0018-semantic-retrieval-accelerator.md); [ADR-0019](0019-systematic-review-as-ledger-records.md); [research note](../research/2026-10-competitive-landscape.md); epic #162

## Context

The field now competes on published numbers: Elicit reports recall, screening sensitivity/specificity and a hallucination rate; Ai2's AstaBench reports accuracy against cost and restricts retrieval to papers older than a task's date so results survive a changing literature; Covidence documents the validation basis of each automation. Those figures are the vendors' own, with differing definitions.

We publish none. We say "24 records became 19" for one live run and "nothing is approximated silently", but we cannot say how much of a field's relevant literature Discover finds, nor how accurate extraction is. Two decisions depend on a measurement: whether to add embeddings (ADR-0018 waits for "a measured lexical miss") and whether a model may screen (ADR-0019).

Constraints:

1. **The measure must be ours.** Vendor figures use their definitions and data.
2. **No leakage.** A system that has read the answer is not tested. Date restriction and frozen inputs matter.
3. **Every figure carries its denominator.** No bare percentage.
4. **Cost belongs in the result.** Voting many times can raise accuracy at a price (Ai2's point).

## Decision

1. **Recall of discovery** is measured against published systematic reviews. For each review in a small, owner-chosen set, take the studies it included, run Discover from the review's stated question and search strategy **restricted to records dated before the review's search date**, and report: how many included studies were found, by which provider, at which rank, and how many were unresolvable. The result is a table per review, not one average.

2. **Extraction accuracy** is measured on a frozen set of papers with values extracted by two people and reconciled. The score is per field type, with `not_reported` counted separately, and **the locator check is reported apart from the value check**: a correct value at a wrong passage is a different failure.

3. **Cost is reported with accuracy**: model calls, tokens and wall time per paper or per search, next to each result, for each configuration compared.

4. **Frozen means frozen.** Inputs, prompts, model ids, provider responses (recorded) and the scoring script are stored and hashed. A change makes a new run, never a rewrite. This reuses the case tooling from #164.

5. **No single headline number.** Results are published per review and per field type, with the cases that failed listed.

6. **The measurement gates other work.** ADR-0018's spike uses the recall table to show a lexical miss; ADR-0019's "model as second reviewer" setting is available only for a configuration whose measured result the person can read.

7. **Small first.** Start with three published reviews the owner knows well, in the owner's field, before any claim of generality.

## Options considered

### Option A — Quote vendor figures or none

- **Pros:** Free.
- **Cons:** Not comparable and not ours.
- **Rejected because:** constraint 1.

### Option B — Adopt AstaBench as is

- **Pros:** Maintained, open, has the cost/accuracy frontier and date restriction.
- **Cons:** Tests agents on Ai2's tasks and corpus, not our ledger and library; useful as a reference, not a substitute.
- **Rejected as the whole answer; kept as a method** to borrow (date-restricted retrieval, Pareto reporting).

### Option C — Continuous automated benchmark on every commit

- **Pros:** Catches regressions.
- **Cons:** Provider calls and model cost per run; flaky.
- **Rejected because:** frozen recorded responses make a cheap regression test possible later; the first need is a baseline.

## Consequences

### Positive

- Statements about quality become statements we can defend.
- The semantic-retrieval question gets evidence either way.
- Failures become a list to fix.

### Negative

- Labelling extraction by two people takes expert time.
- Published reviews are a biased target: they used particular databases, and the included set reflects what their authors could find.
- Date restriction is imperfect: providers update records after the fact.
- A small set will not support general claims, and we must say so.

### Neutral

- It tests our pipeline, not whether the science in a review is right.

## Compliance

- **ADR-0007/0008:** recall is reported with per-provider coverage.
- **ADR-0018:** supplies the measured lexical miss, or shows there is none.
- **ADR-0019:** gates the model-as-reviewer setting.
- **Epic #162:** shares frozen-case tooling with #164/#165.
- **Reconsider if:** the owner cannot find three published reviews with recoverable search strategies in their field, or provider records change so fast that date restriction cannot be reproduced.

## Amendment: acceptance review (2026-12-10)

**Accepted as intent.** Only classification cases exist (`experiments/classification-cases/`).

**Changes to the decision, to build:**
1. Decision 1 reports precision beside recall, with the number of candidates screened as denominator. Recall alone rewards a broad query.
2. Each figure says that date restriction uses the providers' present records, which change after publication.
3. Decision 6 and [ADR-0018](0018-semantic-retrieval-accelerator.md): ADR-0018 was accepted on its own measurement (`experiments/rag-eval/report.md`) for cross-language queries only. The gate of decision 6 stands for any wider use of vectors and for a model as reviewer. The owner confirmed this reading on 2026-12-10, with the general rule that a later record prevails over an earlier one.
4. First unit: choose the three published reviews and freeze the sets.

Accepted here means the design intent is accepted (README of this folder). By the owner's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.
