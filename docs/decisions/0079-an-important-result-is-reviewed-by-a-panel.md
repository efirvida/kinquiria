# ADR-0079 — Important results go before a panel of scientific reviewers, never before one

**Date:** 2026-12-23
**Status:** Accepted as a starting point, to be adjusted by results (owner, 2026-12-23). The owner asked for several judges and reviewers for results, findings and important data, "something like Judgment Day", because one reviewer cannot judge the results of an investigation. They then made it precise: the judges are not judges of code; think of them as the panel of reviewers of a scientific article, who evaluate it technically (2026-12-23).
**Implementation:** partly, for its first step: `review_panel` runs 2 to 4 blind reviewers of one kind and one `judge` that compares them (`packages/harness/src/delegation/service.ts`).
**Supersedes:** [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md) decision 3
**Related:** [ADR-0001](0001-scoped-versioned-checks.md), [ADR-0016](0016-ledger-and-code-harness.md) decision 3, [ADR-0021](0021-measuring-our-own-recall-and-extraction.md), [ADR-0023](0023-pre-submission-readiness.md) decision 5, [ADR-0078](0078-seven-roles-and-one-setting-for-each.md)

## Context

Today a panel asks several models the same question once, and a judge says where they differ. Nobody tries to refute a finding, nobody answers it, and nothing is examined again after a correction.

Judgment Day, in gentle-pi, was read as a model (`jd-judge-a`, `jd-judge-b`, `jd-fix-agent`): two judges who do not see each other, a frozen subject, findings with evidence, and at most two rounds. It examines code, so only its form is taken: the content here is that of the peer review of an article.

**More judges are not enough.** From the abstracts of four preprints, read on 2026-12-23; none was read in full:

- Nine models of seven families were worth about two independent votes, and the best single judge equalled or beat the panel ([2605.29800](https://arxiv.org/abs/2605.29800)). The tasks were language inference, not research.
- Ten judges were worth about 3.5, and the strongest models shared more errors, also across providers ([2609.22512](https://arxiv.org/abs/2609.22512)).
- Free debate among small models of one kind made them conform, at 2.1 to 3.4 times the tokens, for equal or lower accuracy ([2605.00914](https://arxiv.org/abs/2605.00914)).

So the strength must come from **different questions, evidence that is not a model's opinion, an attempt to refute, and people**; not from the number of votes.

## Decision

1. **The model is the peer review of a journal.** The subject is a result, a finding, a set of data, or a whole manuscript (this takes in ADR-0023 decision 5).
2. **Three levels, named by what they are worth:**

   | Level | Who | For |
   | --- | --- | --- |
   | *Second look* | One reviewer. Shown as one opinion, never as reviewed | Drafts |
   | *Review* | Two reviewers or more on the same questions, of different model families when there are | A claim |
   | *Panel* | A panel of three to five reviewers, with the author's answer and judges | What a paper or a decision rests on |

3. **Each reviewer on the panel has a speciality, chosen for the subject.** For a paper on fatigue of bonded joints: fatigue of adhesives, experimental method, statistics of life data, numerical modelling, and one from a neighbouring field who questions what the others take for granted. The application proposes the panel from the project's description and the subject; the person changes it before it starts. A speciality is a written profile (what it knows, what it always asks, which works of the library it reads), not a new role.
4. **Each reviewer reads the whole subject and writes a technical report,** as for a journal: what is claimed and what is new, whether the design can answer the question, whether data and analysis support the conclusion, other explanations, what is missing, what must be done before it can stand. Concerns are *major* or *minor*, and each points at a passage, a number or a figure.
5. **The panel works in six steps:**
   1. **Freeze** the subject, its data, code and sources by version.
   2. **Prepare the evidence** that is no opinion: run the calculation again, compare with a known case, units, numbers that agree, quotations that exist. Every reviewer receives it.
   3. **Reports, blind:** no reviewer sees another's report or the agent's reasons.
   4. **The author answers** each major concern, point by point: with evidence, with a change, or by accepting it. The author is the person, with the agent's help; the agent may draft the answer and never sends it alone.
   5. **Second report:** each reviewer reads the answer and the other reports, and says for each major concern *resolved*, *not resolved* or *changed my mind*, with the reason. The first report is kept, so that following the majority can be seen.
   6. **Judges** take only what is still disputed. Three, apart from each other, read reports, answers and evidence, and say for each point which position the evidence supports, or that it cannot be settled.
6. **Nobody averages.** There is no score and no accept or reject. A concern held by one reviewer stays in view with its reason. A failed calculation or a missing quotation cannot be voted away.
7. **The person decides,** and can sit on the panel; so can a coauthor or an invited colleague. People's reports are shown apart from the models'.
8. **The outcome is a page like an editor's letter:** what the panel agrees on, major concerns still open, minor ones, what nobody could judge. Never "verified" (ADR-0001). Each judgment is stored as its own check.
9. **After a revision** the same panel sees only the open concerns and what changed, at most twice.
10. **It starts when the person asks.** The application may suggest it for a claim in the abstract or the conclusions, or before submitting, and says the cost first.
11. **Shared error is said in words:** how many models and families took part, and that several specialities played by one model are not several experts. With one family connected, the page says so before starting.

## Alternatives

- **Reviewers that each answer one narrow question.** Easier to compare and cheaper. It loses what a referee does best: seeing that the parts do not add up to the conclusion. The questions stay as a list inside each report.
- **Many equal judges and a majority vote.** Simple to explain; the evidence above says that it adds little and hides dissent.
- **Free debate until they agree.** It rewards conformity.
- **One strong model.** Cheap, and at times as good on average; it leaves the person with one unexamined point of view. It stays as *Second look*.
- **Always examine everything.** The cost would stop people from using it, and ADR-0012 refuses a gate on every answer.

## Consequences

**Positive:** the person meets the referees' objections before the journal does, with time to answer them; the record shows who said what and who changed their mind.

**Negative:** up to five reports, five second reports and three judgments for one subject: slow and costly. A model given a speciality does not gain its knowledge; the profile and the library only direct it. It can look like more certainty than it gives. It needs two model families to be worth its name.

## To settle in the detailed analysis

1. Measure it before promising anything: articles with planted errors, and articles whose published reviews are open, at each level; concerns found, false alarms and cost (ADR-0021).
2. Whether specialities find more than the same reviewer repeated.
3. Whether judges add anything after the second reports.
4. How many reviewers for a single claim, for data and for a manuscript.
5. The name on screen.
