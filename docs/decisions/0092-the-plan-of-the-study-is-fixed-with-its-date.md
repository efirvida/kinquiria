# ADR-0092 — The plan of the study is fixed with its date

**Date:** 2026-12-27
**Status:** Accepted. The maintainer approved the plan of the study as part of the proposal of 2026-12-26; its shape was decided while it was built and is open to change once it is used.
**Implementation:** built 2026-12-27.
**Extends:** [ADR-0001](0001-scoped-versioned-checks.md), [ADR-0023](0023-pre-submission-readiness.md), [ADR-0056](0056-pdf-reader-and-annotations.md)

## Context

A finding that was looked for and one that was met on the way are both worth having, and they do not weigh the same. When a study has no record of what was expected, nobody can tell them apart later, the authors included. The application knows when each result was kept and what each claim rests on. It did not know what the person meant to look for.

## Decision

1. **A project has one plan of the study: six short questions.** What do you want to find out, what do you expect to find (one thing on each line), what do you measure and how many, how will you analyse it, what will you leave out, and what would show that you are wrong. Only the first is needed. An empty answer is shown as not said.
2. **It is a draft until the person fixes it.** Fixing keeps it with the date and their name. A fixed version is never written over: a change is a new version with its reason, and all of them can be read.
3. **The page says what it can know, and judges nothing.** Each version says how many results of the person were kept before it was fixed. There is no mark for a good or a bad plan.
4. **A claim says "planned" or "found on the way", because the person says so.** A planned one names the expectation it answers and since when that is in the plan. When a result it rests on was kept before that day, the claim says it. An expectation with the same words keeps its first day through the versions; other words are another expectation. A claim that says nothing is listed as such.
5. **What is said of a claim lives with the plan, not in the record of the claim.** It is no check and no evidence. It makes no new version of the claim, and its checks stay.
6. **The agent reads the plan and never writes it** (`study_plan`). It is told to say when an analysis or a finding is not in the plan. A plan that it could write or fix would say nothing of when the person decided. The first rule of each turn now says that a question about the person's own work starts with the plan and the kept results, and the library comes after. Without it the smallest of three models answered from the library alone and never looked at the results.
7. **The methods drafted from the records tell the plan:** when it was fixed and against how many results, each change with its reason, and what was expected.

The file is `.kinquiria/study-plan.json`, one for the project, with its versions and the dated words on each claim.

## Alternatives

- **A note with a template.** Nothing new to build, and a note can be edited at any time: its date would prove nothing, and no claim could name one of its lines.
- **To register the plan at a public registry.** It is what gives proof to others. The date here is the clock of this computer, so it helps the person and those who read the project; it does not replace a registry.
- **To work out from the dates whether a claim was planned.** The dates say what came first and not what was meant.

## Consequences

- The date can be made false by who controls the computer. The page never calls it proof.
- A plan written late is accepted and says that it was late.
