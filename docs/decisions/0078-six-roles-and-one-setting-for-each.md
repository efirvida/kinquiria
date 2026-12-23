# ADR-0078 — Six roles, and one setting for each

**Date:** 2026-12-23
**Status:** Proposed. The owner asked for a review of every role because the screens of *Agent* and *Settings* depend on it (2026-12-23).
**Implementation:** none.
**Would supersede:** [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md) decisions 2 and 3 (the list of postures; the judge); [ADR-0013](0013-desktop-workbench.md) decision 21, the kinds of work
**Related:** [ADR-0001](0001-scoped-versioned-checks.md), [ADR-0019](0019-systematic-review-as-ledger-records.md), [ADR-0022](0022-writing-assistance-in-the-manuscript-editor.md), [ADR-0023](0023-pre-submission-readiness.md), [ADR-0077](0077-an-analysis-role-instead-of-a-programming-agent.md)

## Context

There is one agent that talks and six helpers: `scout`, `worker`, `writer`, `verifier`, `critic`, `judge`. Settings offer twelve kinds of work. Read in the code on 2026-12-23:

- **Most of those settings do nothing.** The server uses the model of *conversation*, of *literature search* (to screen results) and of *extraction* (keywords and themes). A delegated helper gets the model the conversation agent names, or else the conversation's own (`extensions/delegation.js`). The choices for writing, checking claims, method review and comparing reviews never reach it.
- **`verifier` and `critic` are one role twice:** both read only, start fresh, and return the same report. The only tool that differs is the check of a quotation. What changes is the question asked, and that already has a home: the review lenses.
- **`worker` is two roles in one:** it reads papers and it has a shell. Whole documents written by strangers, which can carry instructions, reach a helper that can run commands.
- **`judge` compares reports that already have a fixed form:** subject, dimension, outcome, reason. Most of that comparison is arithmetic.
- **`writer` only fills templates from the ledger.** The style and language help of ADR-0022 has no role that can do it.

## The rule

A role exists only when its **permissions** or its **context** must differ. A way of working is an instruction (a skill or a lens), not a role. So a new field of science adds lenses and skills, never helpers.

## Decision (proposed)

| Role | Does | May not | From |
| --- | --- | --- | --- |
| **Agent** | Talks with the person, plans, puts results together | Change the record without the person | orchestrator |
| **Searcher** | Finds works online, in the library and in the notes; suggests relevance | Import or download | `scout` |
| **Reader** | Takes data out of papers and files, each value with its quotation and place; suggests keywords and themes | Run commands; use the network | half of `worker` |
| **Analyst** | Writes and runs calculations, scripts and cells | Change files without a suggestion | the other half; ADR-0077 |
| **Writer** | Drafts from claims; suggests style and translation | Add a claim, a citation or a number | `writer`, widened |
| **Reviewer** | Judges one question at a time without seeing the author's reasons | Write, search, or say "correct" as a whole | `verifier` and `critic` |

1. **The reviewer takes a lens:** sources, method, statistics, calculation and code, clarity. Three exist; two are new. The two dimensions of ADR-0001 stay apart in the record: a lens names its dimension.
2. **The comparison of independent reviews is computed,** not judged by a model: where they agree, where they differ, and a warning when the models share a family. The reviewers' own words are shown side by side. No verdict, as today.
3. **Settings have six rows, one for each role,** and *Reviewer* takes two models or more. A new installation has one choice, the agent's model; the other five say *Same as the agent* until changed.
4. **The choice is applied.** A delegated helper runs with the model and thinking level of its row. The conversation agent does not choose models.
5. **On screen the work is named, never the helper** (ADR-0013 decision 17): Searching, Reading, Analysis, Writing, Reviewing.
6. **The agent answers small things itself.** Delegate when the work needs other permissions, a fresh view, or a lot of reading; not for every task that falls in a charter. This changes ADR-0012 decision 1, whose cost was measured at about 6.6 times the tokens in one sample.
7. **Stored choices move:** verification and method review to *Reviewer*; extraction to *Reader*; writing code to *Analyst*; the rest is dropped.

## Not added, and why

- **Planner:** planning is the agent's conversation with the person.
- **Librarian:** keywords and themes are bounded questions with a checked answer; they use the reader's model.
- **An expert for each field:** the project's description, its library and the lenses carry the field.
- **Statistician:** a lens, and the analyst's work.

## What it means for the screens

- *Settings, Agent and models:* six rows instead of twelve; one list of reviewers instead of three.
- *Agent:* no *Code* group and no *Code session…*. A code change appears as a suggestion in the session.
- *Usage:* six kinds.
- *Review:* one page for any review; its title is the lens.

## Consequences

**Positive:** half the settings, and all of them work; the helper that reads whole papers cannot run commands; a new field needs no new helper.

**Negative:** the analyst still sees short passages of papers, so what it runs must stay isolated and allowed by the person. The judge could notice that reviewers share an unstated assumption; arithmetic cannot. Reports already stored name the old roles and must stay readable. Prompts for four roles are written again and must be measured.

## To settle in the detailed analysis

1. Decision 6: the owner chose delegation by kind of task on 2026-10-25. Measure both on the same tasks.
2. Whether losing the judge loses anything: run old panels both ways.
3. How a reader's report enters the extraction table of ADR-0019.
4. Whether the reviewer's two dimensions need different models in practice.
