# ADR-0019 — Systematic review as ledger records: protocol, screening, extraction, flow

**Date:** 2026-10-26
**Status:** Accepted (intent, 2026-12-10, acceptance review; not built; to build before the first version is released). History: Proposed (no spike run)
**Implementation:** none. No protocol, screening or extraction record kind exists.
**Implementation (2026-12-10):** no protocol, conflict or extraction record exists. Discover already screens: per-work judgments in `packages/harness/src/discover-screen.ts` and a prompt-version hash in `discover-store.ts`, without criterion, stage or quote locator.
**Supersedes:** —
**Related:** [ADR-0001](0001-scoped-versioned-checks.md); [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0006](0006-structural-locators.md); [ADR-0008](0008-external-discovery-connector.md); [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md); [ADR-0014](0014-agent-access-to-workspace-knowledge.md); [ADR-0016](0016-ledger-and-code-harness.md); [research note](../research/2026-10-competitive-landscape.md); ARCHITECTURE.md (PRISMA as a method skill, line 232)

## Context

Elicit (2026-05), Covidence and Rayyan sell a screening-and-extraction workflow: criteria, dual review, an exclusion reason with a quote for each decision, extraction with every value linked to its source passage, and a PRISMA 2020 flow diagram built from what happened. Elicit lets its model be the second reviewer. Covidence documents each automation with a rule that humans screen everything and verify every suggestion. These claims are the vendors' own.

We already hold the pieces such a workflow needs, and a hosted product does not: multi-provider search with per-provider coverage (ADR-0008), one identity per work (ADR-0005), exact locators (ADR-0006), scoped checks (ADR-0001), blind panels (ADR-0012) and "the agent proposes, a person decides" (ADR-0014). What is missing is the records that tie them into a review: nothing says which criteria a decision used, who made it, or why a paper was excluded. ARCHITECTURE.md decided PRISMA would be a method skill and a report template, not a mandatory workflow. That still holds; this ADR makes the audit trail exist so the template has something to read.

Constraints that carry the weight:

1. **No global verdict.** "Included" is a decision under one protocol version, not a property of the paper.
2. **Search is not complete.** The flow diagram must show the providers asked, their coverage and what they could not express, as the Discover view already does.
3. **A model is a proposer.** A model's screening decision never closes a record. Whether a model may count as a second reviewer is a protocol setting a person chooses, and it is reported as such.
4. **Extraction is evidence.** A value without a locator is not stored as extracted.

## Decision

1. **A protocol is a versioned record.** It holds the question, eligibility criteria (each with an id), the providers and queries to run, the extraction fields (each with a type and a definition) and the reviewer rule (one reviewer, two humans, or human plus model-as-proposal). A change makes a new version; decisions stay bound to the version they used.

2. **A screening decision is a record** with: the source (resolved identity), the stage (title-abstract or full text), the protocol version, the reviewer (a person, or a model as a proposal), the outcome (`include`, `exclude`, `unclear`), the criterion id for an exclusion, and a **quote with a locator** when the stage has text. `unclear` is always available and is never rounded to `include`.

3. **Conflicts are data.** Two decisions that differ create a conflict record. A person resolves it with a reason. The record keeps both decisions.

4. **A model's decision is a proposal** in the sense of ADR-0014. Its model id, prompt version and packet are stored. Where the protocol allows a model as second reviewer, the report says so in words, with the number of decisions it made and the number a person overrode.

5. **An extraction cell is a record** with the field id, the value, a locator and quote for every value, and a state: `proposed`, `confirmed`, `overridden`, `not_reported`. `not_reported` is a valid value and is counted. A cell whose locator does not validate (ADR-0001, locator check) is shown as invalid, not hidden.

6. **The flow is derived, never stored.** Identified, deduplicated, screened, excluded (by criterion), full text sought, full text not retrieved, included. Each number links to the records behind it. Where the data is incomplete, the diagram shows the denominator it could not reach.

7. **The report is built from the records** and fails closed like manuscripts do: a number without records behind it stays visible and is reported.

8. **No threshold claims.** The product does not state "97% sensitivity". If a measurement is shown, it is ours, on a frozen set, with its denominator (ADR-0021).

## Options considered

### Option A — Keep PRISMA as a skill and template only

- **Pros:** Nothing to build.
- **Cons:** Without records the template has nothing to read. Each review would be reconstructed from chat.
- **Rejected because:** the audit trail is what the ledger is for.

### Option B — Integrate Covidence or Rayyan

- **Pros:** Teams already use them.
- **Cons:** Hosted, closed, no API we can rely on for write-back; two sources of truth; breaks local-first.
- **Rejected because:** of ADR-0016 (one epistemic authority). Import/export of their CSV/RIS files stays possible (an issue).

### Option C — Let the model screen and report only the result

- **Pros:** Fast.
- **Cons:** Unverifiable; exactly what reviewers distrust.
- **Rejected because:** of constraint 3 and ADR-0014.

### Option D — A new posture for screening

- **Pros:** Clear name.
- **Cons:** ADR-0012 already routes this to `scout`/`worker`/`verifier`; a new posture adds a surface to maintain.
- **Rejected because:** screening is a `worker` task with a fixed packet, and the verifier can re-check quotes.

## Consequences

### Positive

- A reviewer can answer "why was this excluded, under which version of the criteria, by whom" from the record.
- The flow diagram and the characteristics table are views, so they cannot drift from the data.
- Disagreement between two reviewers or between a person and a model is visible and countable.
- Reuses blind panels: a screening question that matters can go to `review_panel`.

### Negative

- Three new record kinds, a state machine for cells, and a conflict flow add to the schema and migration surface.
- Quotes at the title-abstract stage are short. Full-text stages depend on text availability (ADR-0010) and locators (ADR-0006), so the flow will show many "full text not retrieved".
- Dual review needs two people, which depends on collaboration (#38). Until then, "human plus model-as-proposal" is the only two-reviewer mode.
- Systematic-review users are a demanding audience. A half-built version will be judged against Covidence.
- Risk of bias, GRADE and meta-analysis are not covered.

### Neutral

- It does not make a review "valid". It makes it inspectable.

## Compliance

- **ADR-0001:** no global status; decisions bound to a protocol version.
- **ADR-0005/0008:** identity and coverage come from the existing resolver and providers.
- **ADR-0006:** every exclusion quote and extraction value carries a locator.
- **ADR-0012:** screening is a `worker` task; panels on request.
- **ADR-0014:** model decisions are proposals bound to revisions.
- **ADR-0016:** records live in the ledger.
- **Reconsider if:** a spike on one published systematic review shows that reviewers will not record criteria ids or quotes in practice, or that the derived flow disagrees with the published one for reasons the records cannot explain.

## Amendment: acceptance review (2026-12-10)

**Accepted as intent.** ADR-0066 listed it as waiting; it is now built before the release.

**Changes to the decision, to build:**
1. One screening record, not two. Discover's judgment is extended to this record's form (criterion id, stage, outcome, quote with its locator); a second store beside it is not made.
2. Until there are several people (collaboration), "reviewer: a person" is the one local person, and the record says so. Two-reviewer agreement is not claimed.
3. Decision 8: an accuracy figure for a model's screening is shown only with the set, the date and the model it was measured on (ADR-0021). With no measurement the interface says "not measured".

Accepted here means the design intent is accepted (README of this folder). By the owner's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.
