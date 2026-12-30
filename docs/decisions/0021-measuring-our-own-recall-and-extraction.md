# ADR-0021 — Measuring our own recall and extraction, with cost, on frozen sets

**Date:** 2026-10-26
**Status:** Accepted (intent, 2026-12-10, acceptance review; built in part). History: Proposed (no spike run)
**Implementation:** decisions 1 and 4, for searches written by hand, measured on three published reviews on 2026-12-25 (figures under "Measured on 2026-12-25"). Searches made by the agent were measured on the three reviews on 2026-12-27. Extraction was built later with the systematic reviews ([ADR-0019](0019-systematic-review-as-ledger-records.md)); its accuracy needs people. The cost (decision 4) is given up: what a call costs is set by the provider and changes, so a number kept here would be wrong soon; the model and the effort of each measurement are written with it. Not done: three reviews of the maintainer's field (decision 7).
**Supersedes:** —
**Related:** [ADR-0007](0007-grounded-retrieval.md); [ADR-0008](0008-external-discovery-connector.md); [ADR-0018](0018-semantic-retrieval-accelerator.md); [ADR-0019](0019-systematic-review-as-ledger-records.md); epic #162

## Context

The field now competes on published numbers: Elicit reports recall, screening sensitivity/specificity and a hallucination rate; Ai2's AstaBench reports accuracy against cost and restricts retrieval to papers older than a task's date so results survive a changing literature; Covidence documents the validation basis of each automation. Those figures are the vendors' own, with differing definitions.

We publish none. We say "24 records became 19" for one live run and "nothing is approximated silently", but we cannot say how much of a field's relevant literature Discover finds, nor how accurate extraction is. Two decisions depend on a measurement: whether to add embeddings (ADR-0018 waits for "a measured lexical miss") and whether a model may screen (ADR-0019).

Constraints:

1. **The measure must be ours.** Vendor figures use their definitions and data.
2. **No leakage.** A system that has read the answer is not tested. Date restriction and frozen inputs matter.
3. **Every figure carries its denominator.** No bare percentage.
4. **Cost belongs in the result.** Voting many times can raise accuracy at a price (Ai2's point).

## Decision

1. **Recall of discovery** is measured against published systematic reviews. For each review in a small, maintainer-chosen set, take the studies it included, run Discover from the review's stated question and search strategy **restricted to records dated before the review's search date**, and report: how many included studies were found, by which provider, at which rank, and how many were unresolvable. The result is a table per review, not one average.

2. **Extraction accuracy** is measured on a frozen set of papers with values extracted by two people and reconciled. The score is per field type, with `not_reported` counted separately, and **the locator check is reported apart from the value check**: a correct value at a wrong passage is a different failure.

3. **Cost is reported with accuracy**: model calls, tokens and wall time per paper or per search, next to each result, for each configuration compared.

4. **Frozen means frozen.** Inputs, prompts, model ids, provider responses (recorded) and the scoring script are stored and hashed. A change makes a new run, never a rewrite. This reuses the case tooling from #164.

5. **No single headline number.** Results are published per review and per field type, with the cases that failed listed.

6. **The measurement gates other work.** ADR-0018's spike uses the recall table to show a lexical miss; ADR-0019's "model as second reviewer" setting is available only for a configuration whose measured result the person can read.

7. **Small first.** Start with three published reviews the maintainer knows well, in the maintainer's field, before any claim of generality.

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
- **Reconsider if:** the maintainer cannot find three published reviews with recoverable search strategies in their field, or provider records change so fast that date restriction cannot be reproduced.

## Amendment: acceptance review (2026-12-10)

**Accepted as intent.** Only cases for the classification of titles and abstracts exist.

**Changes to the decision, to build:**
1. Decision 1 reports precision beside recall, with the number of candidates screened as denominator. Recall alone rewards a broad query.
2. Each figure says that date restriction uses the providers' present records, which change after publication.
3. Decision 6 and [ADR-0018](0018-semantic-retrieval-accelerator.md): ADR-0018 was accepted on its own measurement for cross-language queries only. The gate of decision 6 stands for any wider use of vectors and for a model as reviewer. The maintainer confirmed this reading on 2026-12-10, with the general rule that a later record prevails over an earlier one.
4. First unit: choose the three published reviews and freeze the sets.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Measured on 2026-12-25

Three published systematic reviews, with their included studies from the open data set [SYNERGY+](https://github.com/asreview/synergy-dataset). The searches were frozen before any answer was seen, and asked through the application's own connectors (OpenAlex, Crossref, PubMed, arXiv and Semantic Scholar, without keys), up to about 500 records for each source and search, no later than the year of the review's search. No model took part.

| Review | Included studies that can be matched | OpenAlex in the full text: found / records to read | OpenAlex in title and abstract: found / records to read |
| --- | --- | --- | --- |
| Wassenaar 2017, bisphenol A and obesity in rodents | 44 of 44 | 35 / 1,083 | 32 / 777 |
| Viguié 2020, adaptation to climate and energy demand | 295 of 329 | 72 / 1,556 | 132 / 1,564 |
| Cozim-Melges 2024, farming practices and biodiversity | 310 of 323 | 142 / 6,732 | 136 / 3,009 |

- **What changed because of it.** The application asks OpenAlex in title and abstract, and asks Semantic Scholar for the order of citations: in one review its first 500 records held 6 included studies in the order of its ids and 36 in the order of citations.
- **One search written by the agent** (Viguié, one run): seven searches found 68 of 295 in 983 records, against 132 in 1,564 by hand. It was allowed 100 records for each source and search, not 500, so the two are not the same amount of work.
- **Limits.** The configuration was chosen on these same three reviews, and no other set confirms it. A search cannot find the studies that a review took from reference lists. A study can be missed by the matching itself.

## The agent's searches, measured on 2026-12-27

The agent was asked one question for each of the three reviews and nothing else, up to the year of the review's search, 100 records for each source and search, 40 works read by its judges (Claude Sonnet 5.6, one run each).

| Review | By hand: found / records | Agent, before: found / records | Agent, after: found / records |
| --- | --- | --- | --- |
| Wassenaar 2017 (44 can be matched) | 32 / 777 | 33 / 889 | not repeated |
| Viguié 2020 (295) | 132 / 1,564 | 68 / 983 | 78 / 1,308 |
| Cozim-Melges 2024 (310) | 136 / 3,009 | 11 / 1,517 | 39 / 3,223 |

- **A wide search was cut and nobody said so.** "Farming practices and biodiversity" has 3,264 records in OpenAlex and 100 were read. Now `discover_run` answers with `cut`: the searches that have more than was read. The agent writes narrower ones for each part, once, before the works are screened. One call takes up to ten searches.
- **The works read were those of the first search.** The answers were put one after another, so the last ones waited behind hundreds. Now a run has one order, by reciprocal rank fusion (Cormack et al., 2009): first what several searches and databases give, and give early. On the same stored answers for Wassenaar, the first 100 works held 18 included studies and not 7. Crossref has half the weight, because it answers with the records that have any of the words: for Viguié the first 100 held 33 and not 25.
- **What the agent called relevant.** For Viguié, 7 of its 13 are in the review; in the run of 2026-12-25, 2 of 14. For Cozim-Melges none is: its question asks for more than the field studies that the review kept.
- **Limits.** One run for each cell, and the changes were chosen on these same reviews. The search written by hand from the article still finds more: it has the words of the authors, and up to 500 records for each source.
- **Cost.** Seven turns of the agent for a search and its refinement: about 3,500 to 4,000 tokens written and 50,000 to 80,000 new ones read, without the 40 judges, each of which reads one abstract.

## The values read from articles, measured on 2026-12-27

Thirty randomised trials with a free PDF, taken in a random order that was fixed first, from the open data set of [Yun et al.](https://github.com/hyesunyun/llm-meta-analysis), whose annotators read the numbers for a meta-analysis; the direction of each effect comes from [Evidence Inference](https://github.com/jayded/evidence-inference). Each trial was a systematic review of its own in the application, with up to three comparisons: 537 values in all. One run for each model, the same prompts.

| Kind of value | Asked | Haiku 5.5: right / wrong / "not reported", though the reference has it | Sonnet 5.6: the same |
| --- | --- | --- | --- |
| Direction of the effect | 83 | 71 / 5 / 7 | 71 / 5 / 7 |
| Participants analysed | 148 | 105 / 24 / 15 | 99 / 19 / 26 |
| Mean | 110 | 46 / 14 / 14 | 48 / 16 / 10 |
| Standard deviation | 86 | 29 / 7 / 8 | 33 / 7 / 4 |
| Participants with the outcome | 32 | 22 / 0 / 4 | 22 / 2 / 2 |

The other values of each row are blank in the reference. In them the model said "not reported", as it should, in 78 (Haiku) and 84 (Sonnet), and gave a value in 6 and 4. In 4, Haiku gave no answer. 78 values are left out of the table: the annotators computed them (from a standard error, an interval or a percentage), or left them blank with a note that says where the article has them.

- **The place, apart from the value.** The words given are on the page for all but 3 (Haiku) and 2 (Sonnet) of the values. Of the 71 right directions, 57 and 47 rest on the passage that the annotators marked, and the others on another one.
- **Why an answer is not the one of the reference.** All were read one by one against the article, those left out of the table too. Of about 165 for each model: in 36 to 47 the reference is wrong or empty and the article says what was answered; in 34 to 40 the question does not say which time or which count is asked, and the article has several (randomised or analysed, one month or four); 36 are not in the article as they were asked (computed, or a median); 32 to 34 are silences, where the article does say it; and about 10 are errors of the reader, a value that is not the one asked for. This reading was done by one reader, who was not blind to which answer was whose.
- **What a protocol should say.** The time of the measure and which count of participants: it is the largest cause that the person can avoid.

What the measure found wrong in the application, and was corrected before the table was made:

- **Articles lost whole.** 3 of 30 for each model gave nothing, and all that was said was "failed: 1". A judge was given too little room for its answer, one wrong value lost all the others, and it could answer "exclude" when the protocol has no reason to exclude. Now the good values are kept and why the others are not is told.
- **Tables set sideways were not read** (3 of the 30 articles), nor was it said. They are read now, after the rest of their page.
- **Signs without a name.** In 10 of the 30 PDFs a sign, a minus among them, comes as a control character: "−38.2%" was read as "38.2%". Its shape is read now, and one that is not known is written `�`.
- **Two columns read as one.** The pages given to the judges, and those a quote is checked against, had their own finder of columns, an older one. There is one now. Quotes that were not found went from 19 to 2 (Haiku).
- **The wrong arm.** "−15.58 and −14.88 for 300 and 600 mg/day, respectively" was given to the wrong dose. The judges are told to find first which number belongs to what is asked for.

- **Limits.** The corrections were chosen on these same thirty articles, and no other set confirms them. One run for each model: between runs some values change, mostly from a value to "not reported". The trials are all of medicine, in English.
- **Cost.** One call for each article, two when its answer was not in the format; about 40,000 characters of text each. Three at once took about 2 minutes for each article with Sonnet and 3 with Haiku, with the turn of the agent that asked for it.
