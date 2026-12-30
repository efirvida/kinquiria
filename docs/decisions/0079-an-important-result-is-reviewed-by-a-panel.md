# ADR-0079 — Important results go before a panel of scientific reviewers, never before one

**Date:** 2026-12-23
**Status:** Accepted as a starting point, to be adjusted by results (maintainer, 2026-12-23). The maintainer asked for several judges and reviewers for results, findings and important data, "something like Judgment Day", because one reviewer cannot judge the results of an investigation. They then made it precise: the judges are not judges of code; think of them as the panel of reviewers of a scientific article, who evaluate it technically (2026-12-23).
**Implementation:** built with its page (`packages/workbench-app/src/renderer/views/agent/review/`). The rules of the steps are in `packages/core/src/review.ts`; what each part is told and where reviews are kept, in `packages/harness/src/review-panel.ts` and `review-store.ts`; the run and the frozen subject, in `packages/workbench-server/src/reviews.ts` and `review-freeze.ts`. Tried with real models on a demonstration paper with known faults; see [First version](#first-version).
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
10. **It starts when the person asks.** The application may suggest it for a claim in the abstract or the conclusions, or before submitting, and says the cost first. *Note 2026-12-30:* the suggestion is in *Check before submitting*, and nowhere else: a claim whose value is in the abstract or the conclusions and that no panel reviewed is listed there, with the way to have it reviewed.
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

## First version

What was open is settled with the simplest choice that can be changed later (2026-12-23). None of it changes a decision above.

- **Reviewers and judges have no tools.** All that they read goes in one call: their profile, the evidence, and the texts as they were frozen. So no reviewer can look for another's report or for the agent's reasons, and a text that gives orders has nothing to act with. The work is given whole, up to 200,000 characters, or the review does not start. Data, code and sources follow up to 300,000 in all; what is cut or left out is named, to them and to the person. For a manuscript, the works it cites are given by their abstracts.
- **They run inside the application,** as calls of their own behind the same delegation service, five at a time at most. The keys and the servers of models stay in its memory.
- **An answer out of shape is asked for once more** with what was wrong. After that, the reviewer is shown as missing with the reason, and the person can ask again. A panel goes on with two valid reports or more.
- **One reviewer keeps a concern open.** It is settled when who raised it says *resolved* or *changed my mind* and nobody says *not resolved*. A second report that never came settles nothing. Judges receive what is open and the author has not accepted. Similar concerns of two reviewers are not joined; since 2026-12-25 they are shown together (see the amendment).
- **Default reviewers.** A *Review* has one for each model of Settings › Reviewing, from two to five, spread over the families. A *Panel* has none until it is proposed or written. The models are the same for every kind of subject.
- **After a revision** there are no new first reports: the open concerns, the author's answers, second reports, judges.
- **Evidence that exists:** a quotation is in the text of its source; the place it points at, as the ledger's check says; a reproduction recorded in the ledger; whether this version of a script ran whole in a clean session, or a notebook holds an error; values of a manuscript that are the ledger's; cited works that are in the library. Running a calculation again, a known case, units and numbers typed by hand were listed as not checked until 2026-12-30 (see the amendment).
- **In the ledger** only the review of an admitted claim can be recorded, when the person asks: a check for each report, each open concern and each judgment, dimension `methodological-assessment`, with the favourable ones first, because the ledger shows the newest. Other reviews stay in the project's `reviews` folder.
- **The cost** is told before the start as calls and tokens, from the least (no major concern) to the most (all disputed). It is estimated from the length of the texts; there is no estimate in money.

Not measured: whether specialities, second reports or judges find more (points 1 to 4 above).

## Amendment 2026-12-25: what says the same is answered once

In the reviews of the worked example, five reviewers of a manuscript raised 25 major concerns, and all five said that the species are treated as independent, about the same sentence. The author was asked to write 25 answers.

- **Concerns of different reviewers that point at the same words, one quotation inside the other, and share a longer word of their titles are shown together**, with what each one says under their name and one box for the answer. For a claim, which is one sentence, the titles have to share two words. It is a rule of words, with no model and no cost.
- **Nothing is joined in the record.** The answer is kept for each concern, each reviewer decides on their own, and each check of the ledger stays apart. The letter shows them together in the same way, and counts them so.
- **The person can answer each one apart.** The rule can put two different concerns about one sentence side by side; it cannot hide one.

On the three reviews at hand: 25 concerns in 10 places, 25 in 13 and 29 in 17, read by hand. Not measured on other subjects or languages.

## Amendment 2026-12-30: what is no opinion is done, not only listed

Step 2 of decision 5 is built. The review stays at that step while the calculations run, and nobody reads before it ends.

- **A calculation is run again** when the review starts: the calculation under review, or those that made the kept figures, tables and numbers that a claim or a manuscript rests on, after the ones that write what they read. It is the run of ADR-0043: whole, in clean sessions, in a copy of the project, so nothing of the person changes. What comes out is compared with the kept results, with what a notebook shows, and with the tables, pictures and texts the calculation writes. The draft names what will run.
- **What counts as not the same:** a table or a printed line with another number, or a result that did not come out. A picture that is another is said and does not fail the check: another version of the drawing program changes it and not the numbers. A calculation that draws numbers at random without a seed fails, by how much is said.
- **It has thirty minutes in all.** After them it is stopped and listed as not checked, and the reviewers begin. A calculation that changed after the reviewers' copy was made is not compared.
- **A known case is named by the author**: a script or a notebook of the project that repeats a case whose result is known and stops with an error when it does not come out. It runs with the rest, and the reviewers receive its code. Code with no assertion that runs compares nothing, and is listed as not checked. The application cannot know which case is a good one, nor how near is near enough, so it does not choose one.
- **What a run can say** (2026-12-30): the code and the results of before are those of the copy, so the person can go on writing. What a link leads to outside the project is copied too, so a run writes on nothing of the person. A result that does not come out fails, a file of any kind too; a time or a date that is another is not a failure; and code that cannot run here, or a kept result that nothing is laid beside, is named and not checked.
- **Units are read whole**, with their powers: m s⁻¹ is m/s, and m is not. A number typed by hand is linked with a table only by its digits, so another unit beside it is a question; beside a value that the manuscript takes from the ledger it is a failure.
- **Numbers typed by hand** in a manuscript take the check before submitting (ADR-0023). Wrong arithmetic fails: a p-value that its statistic does not give, a percentage that its count does not give, parts that do not add up. Sizes that differ and means that are not possible are given as questions. Numbers that nothing in the project stands for, and what a figure shows, are listed as not checked.
- **Units** are compared where two places say one: beside a number of the text, and in the kept table it comes from (ADR-0095). A number typed by hand is taken for the one of the table when it has three digits or more. The check before submitting says it too. Whether the units of an equation or of a script agree is not checked.
