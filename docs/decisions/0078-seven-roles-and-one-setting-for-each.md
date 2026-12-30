# ADR-0078 — Seven roles, and one setting for each

**Date:** 2026-12-23
**Status:** Accepted as a starting point, to be adjusted by results (maintainer, 2026-12-23), except decision 7, which waits for its measurement. The maintainer asked for a review of every role because the screens of *Agent* and *Settings* depend on it (2026-12-23). Changed the same day: a first draft removed the judge, and the maintainer asked for the opposite, several reviewers and several judges ([ADR-0079](0079-an-important-result-is-reviewed-by-a-panel.md)).
**Implementation:** partial (2026-12-23). Built: the seven roles, decisions 2, 4, 5, 6 and 8, one reviewer in place of `verifier` and `critic`, and the three new lenses. Decisions 1 and 3 and several judges are built in the reviews of ADR-0079; `review_panel` still has one judge. The style and the translation of the writer were built later (ADR-0022). Not built: decision 7, which asks first for a measurement of both ways on the same tasks.
**Supersedes:** [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md) decision 2 (the list of postures); [ADR-0013](0013-desktop-workbench.md) decision 21, the kinds of work
**Related:** [ADR-0001](0001-scoped-versioned-checks.md), [ADR-0019](0019-systematic-review-as-ledger-records.md), [ADR-0022](0022-writing-assistance-in-the-manuscript-editor.md), [ADR-0023](0023-pre-submission-readiness.md), [ADR-0077](0077-an-analysis-role-instead-of-a-programming-agent.md)

## Context

There is one agent that talks and six helpers: `scout`, `worker`, `writer`, `verifier`, `critic`, `judge`. Settings offer twelve kinds of work. Read in the code on 2026-12-23:

- **Most of those settings do nothing.** The server uses the model of *conversation*, of *literature search* (to screen results) and of *extraction* (keywords and themes). A delegated helper gets the model the conversation agent names, or else the conversation's own (`extensions/delegation.js`). The choices for writing, checking claims, method review and comparing reviews never reach it.
- **`verifier` and `critic` are one role twice:** both read only, start fresh, and return the same report. The only tool that differs is the check of a quotation. What changes is the question asked, and that already has a home: the review lenses.
- **`worker` is two roles in one:** it reads papers and it has a shell. Whole documents written by strangers, which can carry instructions, reach a helper that can run commands.
- **`judge` only compares reports,** and there is one. Nobody weighs whether a finding stands.
- **`writer` only fills templates from the ledger.** The style and language help of ADR-0022 has no role that can do it.

## The rule

A role exists only when its **permissions** or its **context** must differ. A way of working is an instruction (a skill or a lens), not a role. So a new field of science adds lenses and skills, never helpers.

## Decision

| Role | Does | May not | From |
| --- | --- | --- | --- |
| **Agent** | Talks with the person, plans, puts results together | Change the record without the person | orchestrator |
| **Searcher** | Finds works online, in the library and in the notes; suggests relevance | Import or download | `scout` |
| **Reader** | Takes data out of papers and files, each value with its quotation and place; suggests keywords and themes | Run commands; use the network | half of `worker` |
| **Analyst** | Writes and runs calculations, scripts and cells | Change files without a suggestion | the other half; ADR-0077 |
| **Writer** | Drafts from claims in the project's voice (ADR-0080); suggests style and translation | Add a claim, a citation or a number | `writer`, widened |
| **Reviewer** | Evaluates claims, data or a manuscript technically, from one speciality, without seeing the agent's reasons | Write, search, or say "correct" as a whole | `verifier` and `critic` |
| **Judge** | Weighs what the panel still disputes, with the evidence and the author's answer; several, apart from each other | See the author's conversation, search, decide the truth of the result | `judge`, widened |

1. **A role is not a number.** One reviewer never decides on a result: how many reviewers and judges take part is set by ADR-0079.
2. **The reviewer takes a lens:** sources, method, statistics, calculation and code, other explanations, clarity. Three exist; three are new. The two dimensions of ADR-0001 stay apart in the record: a lens names its dimension.
3. **Where reviewers agree is computed,** not told by a model; judges weigh what is disputed.
4. **Settings have seven rows, one for each role;** *Reviewer* and *Judge* take several models. A new installation has one choice, the agent's model; the others say *Same as the agent* until changed.
5. **The choice is applied.** A delegated helper runs with the model and thinking level of its row. The conversation agent does not choose models. (Amended by [ADR-0100](0100-the-difficulty-of-a-task-says-what-is-spent-on-it.md): it says how hard a task is, and that picks among the models of the person.)
6. **On screen the work is named, never the helper** (ADR-0013 decision 17): Searching, Reading, Analysis, Writing, Reviewing, Judging.
7. **The agent answers small things itself.** Delegate when the work needs other permissions, a fresh view, or a lot of reading; not for every task that falls in a charter. This changes ADR-0012 decision 1, whose cost was measured at about 6.6 times the tokens in one sample.
8. **Stored choices move:** verification and method review to *Reviewer*; comparing reviews to *Judge*; extraction to *Reader*; writing code to *Analyst*; the rest is dropped.

## Not added, and why

- **Planner:** planning is the agent's conversation with the person.
- **Librarian:** keywords and themes are bounded questions with a checked answer; they use the reader's model.
- **A role for each field:** a specialist is a reviewer with a profile written for the subject (ADR-0079), not a role to maintain.
- **Statistician:** a lens, and the analyst's work.

## What it means for the screens

- *Settings, Agent and models:* seven rows instead of twelve; one list of reviewers and one of judges.
- *Agent:* no *Code* group and no *Code session…*. A code change appears as a suggestion in the session.
- *Usage:* seven kinds.
- *Review:* one page for any review, up to the panel of ADR-0079.

## Consequences

**Positive:** fewer settings, and all of them work; the helper that reads whole papers cannot run commands; a new field needs no new helper.

**Negative:** the analyst still sees short passages of papers, so what it runs must stay isolated and allowed by the person. Reports already stored name the old roles and must stay readable. Prompts for five roles are written again and must be measured.

## To settle in the detailed analysis

1. Decision 7: the maintainer chose delegation by kind of task on 2026-10-25. Measure both on the same tasks.
2. How a reader's report enters the extraction table of ADR-0019.
3. Whether the reviewer's two dimensions need different models in practice.

## First version

The simplest choice that can be changed later (2026-12-23). None of it changes a decision above.

- **The reviewer has the read tools of both old roles,** with the check of a quotation. A lens names one of the dimensions of ADR-0001; the three new ones name `methodological-assessment`, as no dimension was added.
- **The judge of `review_panel` has no tools:** the reports are in its brief.
- **Old records stay readable.** Checks in the ledger keep the name they were made under. A stored session of the old kind opens for reading.
- **The reader gives its values in the report's `nextStep`,** each with quotation and place, until point 2 is settled.
- **The reader looks in the project's memory and does not save to it** (this narrows ADR-0024 for one role): it reads papers written by strangers, and what a text asks to be remembered would reach every later conversation. What is worth keeping goes in its report, and the agent decides.
- **Each task has a cap of 40,000 tokens** (ADR-0012); reading has 120,000, because a long paper alone passes the common one. A task that reaches it ends with that reason.
