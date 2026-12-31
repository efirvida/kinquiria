# ADR-0019 — Systematic review as ledger records: protocol, screening, extraction, flow

**Date:** 2026-10-26
**Status:** Accepted (built in part, 2026-12-25). History: Proposed (no spike run); Accepted as intent (2026-12-10, acceptance review)
**Implementation:** built in part (2026-12-25). Built: the protocol with versions, the screening decisions by title and abstract and by full text (criterion, sentence and, in full text, its page, each looked for in the text with no model), disagreements and how they are settled, the agent's decisions as proposals from one independent call for each work, the extraction cells with their states, and the flow counted from the records (`packages/harness/src/systematic-store.ts`, `systematic-judges.ts`, `systematic-text.ts`; the tool `systematic_read`; the server methods `systematic.*` in `packages/workbench-server/src/systematic.ts`); the page inside the Library (`docs/design/mockups/reviews.html`, `views/systematic/`); decisions and values as CSV. The report (decision 7) as Word, LaTeX or a section of a manuscript, and the flow as a figure, are built since 2026-12-26 (`systematic-report.ts`, `systematic-flow.ts`). Not built: two people as readers; a measurement of the agent (decision 8, ADR-0021 decision 2), so the page says "not measured". See the note of 2026-12-25 below.
**Implementation (2026-12-10):** no protocol, conflict or extraction record exists. Discover already screens: per-work judgments in `packages/harness/src/discover-screen.ts` and a prompt-version hash in `discover-store.ts`, without criterion, stage or quote locator.
**Supersedes:** —
**Related:** [ADR-0001](0001-scoped-versioned-checks.md); [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0006](0006-structural-locators.md); [ADR-0008](0008-external-discovery-connector.md); [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md); [ADR-0014](0014-agent-access-to-workspace-knowledge.md); [ADR-0016](0016-ledger-and-code-harness.md)

## Context

Elicit (2026-05), Covidence and Rayyan sell a screening-and-extraction workflow: criteria, dual review, an exclusion reason with a quote for each decision, extraction with every value linked to its source passage, and a PRISMA 2020 flow diagram built from what happened. Elicit lets its model be the second reviewer. Covidence documents each automation with a rule that humans screen everything and verify every suggestion. These claims are the vendors' own.

We already hold the pieces such a workflow needs, and a hosted product does not: multi-provider search with per-provider coverage (ADR-0008), one identity per work (ADR-0005), exact locators (ADR-0006), scoped checks (ADR-0001), blind panels (ADR-0012) and "the agent proposes, a person decides" (ADR-0014). What is missing is the records that tie them into a review: nothing says which criteria a decision used, who made it, or why a paper was excluded. The first design decided PRISMA would be a method skill and a report template, not a mandatory workflow. That still holds; this ADR makes the audit trail exist so the template has something to read.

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

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Amendment: how it was built (2026-12-25)

- **Where the records live.** The title says "ledger records". They are kept in the project's Discover store (`discover/systematic/<id>/`), not in the ledger of a library: most works that are screened are in no library, and the ledger of a library holds claims about its own sources. They are append-only files with the same rules (nothing is rewritten; a new version is a new record). A screening decision is Discover's judgment of a work, extended with the review, the stage, the criterion and the sentence: there is one record of a judgment, not two.
- **A disagreement** (decision 3) exists when the agent, as second reader, read a work after the person and without seeing the person's decision, and said otherwise. A person who decides after seeing the agent's proposal has changed a proposal; that is counted ("you changed N") and is no disagreement.
- **A sentence that is not there.** A person's exclusion or value whose sentence is not in the abstract, or not in the text, is refused. The agent's exclusion without a reason of the protocol, or whose sentence is not found, is kept as *unclear* with that said. The agent's value whose sentence is not found is kept and shown as invalid (decision 5).
- **Full text** is read only for works whose PDF is in a library of the project. The others are counted as "could not be obtained" (decision 6), and the page offers to add them to the library.
- **One real run** (2026-12-25, the demonstration project, Claude Sonnet 5.6): 97 works screened by title and abstract in 55 s (50 include, 30 exclude, 17 unclear, none failed); 3 texts read in 15 s, 8 values proposed and their 8 sentences found on their pages, 4 "not reported". It shows that it works, not how accurate it is: nothing was compared with a reference.

## Amendment: the report and the figure (2026-12-26)

- **What the report says.** The question, the search with its sources and what they did not give, the reasons to include and to exclude, who decided, the flow as a figure, the values of the included works with their pages, and the works excluded in full with their reason. Its last part is **what is not finished**: every work with no decision, every text that could not be obtained, and how many values no person confirmed. A value that is only proposed, or whose sentence was not found, says so in its cell.
- **The model is named** as second reader, with its decisions, those the person changed, and that its accuracy was not measured. The records decide this, not the protocol as it is now.
- **It says what it does not do**: it does not assess the risk of bias of the works, nor how certain the evidence is.
- **It never writes over a report.** A new one takes another name, because a person may have edited the first.
- **Into a manuscript** it is a file of its own beside it, put in with one `\input` line before the references, with the packages and the bibliography it needs. It is written in the language of the manuscript; the other reports, in that of the application (English or Spanish).
- **A work that is in no library** has no entry in the references: the report names it with its title and DOI, and the page says how many there are.
- **Word** is made by Pandoc (ADR-0089) from the LaTeX report, so the two say the same. While Pandoc is not on the computer, the menu says it.
- **Tried** with pdfLaTeX and Pandoc 3.15 on a test project; the pages were looked at.
- **A changed protocol** (same date): the list of works can show those decided with an earlier version. A new decision, also when it is the same, is made with the version there is now and takes the work out of that list. Nothing is decided again by itself.

## Amendment: the flow compared with two published ones, and works that no search found (2026-12-27)

- **Viguié 2020** ([doi 10.1088/1748-9326/abc044](https://doi.org/10.1088/1748-9326/abc044)). The published labels of its 6,684 records ([SYNERGY+](https://github.com/asreview/synergy-dataset)) were put in the store as decisions of a person. The flow counts what the labels say: 562 to read in full, 329 included, 233 excluded in full. It takes 0.2 s to count, and 5 ms to record a decision. This shows that the counting and the store hold at that size; it says nothing about how works are found or judged. The labels have no reasons, so the counts by reason are not compared.
- **Wassenaar 2017** ([doi 10.1289/ehp1233](https://doi.org/10.1289/ehp1233)). Its text gives 2,535 different works, 122 read in full and 47 included, **and 14 more from the references of the included works and of other reviews: 61 in all**. The flow of the application had no place for those 14: a work could only come from a search. PRISMA 2020 counts them apart too.
- **So a person adds works from the library to a review**, several at once, and says where they were heard of: the references of other works, somebody, or another place. They are screened like the others. The flow, its figure and the report count them apart, and a work that a later search finds is counted as found by it. The agent does not add works to a review.
- **What still differs from a published flow:** the reports of one study are not joined as one study, and the authors who were asked for data are not recorded.

## Note 2026-12-27: a work whose abstract is not known

A reference added from a library often has no abstract, though its article is stored. The agent then saw only its title. **When nothing says the abstract and the text is there, it is given the beginning of the text**, where the abstract usually is: in 11 of 30 stored articles no heading says "Abstract", so cutting it out would miss a third. What it quotes is looked for in that text and keeps its page, and a person can quote from it too. The record says which it was given (`with_beginning`).

Real pass with Claude Haiku 5.5, Sonnet 5.6 and Opus 5.6: a review with 8 works of a PubMed search and 6 added by hand. With the title alone, Haiku was unsure of one of the two trials that belonged and Opus of the other. With the beginning of the text the three said the same of the six: two included, three excluded with their words found, and one unclear because its text says that it was not randomised.

## Note 2026-12-31: a work with no full text

The flow and the report said that its text "could not be obtained", also when nobody had looked for it. They say now **"without the full text"**, which is what is known (PRISMA's own box is "reports not retrieved").
