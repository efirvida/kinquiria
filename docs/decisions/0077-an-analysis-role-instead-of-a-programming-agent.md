# ADR-0077 — An analysis role of our own instead of a programming agent

**Date:** 2026-12-23
**Status:** Accepted (decisions 1 and 6 by the maintainer, 2026-12-23; decisions 2, 3, 4, 5 and 8 on 2026-12-25, by the maintainer's order to build the proposed records that add value). Decision 7 on 2026-12-28, under the maintainer's order of the day before to take the decisions that were waiting.
**Implementation:** built, all decisions (decision 7 on 2026-12-28). Built: decision 6 (no code session can be started; old ones can be read) and the role of decision 1, with the limits of *First version*. Built 2026-12-25: decision 3 (the analyst has `library_retrieve`, `library_read`, `workspace_search` and `workspace_read`, reads and never writes there, and names the reference with its page, or the note, beside the code; what the sources do not give is said as "not found in the project's sources") and decision 4 as far as a brief can ask (units, one case whose answer is known, a second run of a numerical method, the residuals of a fit, each named in the report with what it gave or as not run). Not measured: the role against real tasks (open question 1).
**Supersedes** (the code sessions now, the rest when accepted): [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md) decision 7; [ADR-0013](0013-desktop-workbench.md) decision 17 (the code session) and the code part of decision 21; [ADR-0016](0016-ledger-and-code-harness.md) decision 4 and the review receipt of decision 1; [ADR-0026](0026-knowledge-access-for-code-agents.md) where it names gentle-pi; [ADR-0035](0035-agent-session-proposal-cards-not-built.md) for findings of a code session; [ADR-0059](0059-code-session-grounding-chip-says-not-reported.md)
**Related:** [ADR-0045](0045-acp-driver-for-external-agents.md), [ADR-0073](0073-analysis-scripts-beside-notebooks.md), [ADR-0078](0078-seven-roles-and-one-setting-for-each.md)

## Context

The maintainer asks whether a whole programming environment for agents belongs in a tool for research, or whether dedicated subagents are enough.

What exists, read on 2026-12-23:

- gentle-pi is not embedded. `code_delegate` starts it as a separate process (`packages/harness/src/delegation/code.ts`) and needs `GS_GENTLE_PI`, a path the person sets by hand.
- **The application cannot reach a code session.** Nothing sets `GS_SESSION_KIND=code`, and no repository can be chosen.
- The costly part is decided and not built: a generated home for its eleven subagents, a pinned version with a contract test, five kinds of work in Settings, the repository step, and review receipts in the ledger.
- `code_delegate` refuses a repository inside the research folder. The scripts and notebooks of *Analysis* live inside the project.
- Its review looks at risk, resilience, readability and reliability. ADR-0016 already says that this is no judgment of the method.
- `worker` may compute, but its instructions send code to `code_delegate`. With no gentle-pi, nobody writes analysis code.

## Decision (proposed)

1. **An *analyst* role writes and runs analysis code:** scripts, notebook cells and calculations in the project's own environment, with the kernel and limits of ADR-0073.
2. **Its changes are suggestions,** and running follows the permissions of ADR-0052.
3. **It takes equations, parameters and constants from the library and the notes,** and cites the source beside the code. What it does not find it says; it does not fill the gap from memory. The read-only grounding pack of ADR-0026 is kept for this.
4. **Its work is checked as science:** a known case or an analytical limit, units, convergence, fixed seeds, and a second run. The *reviewer* reads the code with a lens for calculation and code.
5. **A re-run or a measured comparison can support that a result is reproduced; a review only informs** (ADR-0016 decision 3, kept). A `Run` still records the environment and the exact code.
6. **There are no code sessions.** A session can write code when the work needs it.
7. **gentle-pi, `code_delegate`, `GS_SESSION_KIND` and the five code settings are removed.**
8. **Large software of one's own** (a solver with its own repository) is left to the person's tools or to an external agent (ADR-0045), after the first version.

## Alternatives

- **Keep gentle-pi and build the rest.** Strongest for large software: tests first, bounded changes, review. Its cost falls on every release, for a need most projects do not have.
- **Keep it as an optional extra.** Less to remove, but it keeps two kinds of session and two review vocabularies.
- **Let the conversation agent write the code.** Fewer parts and cheaper. It gives up the separate context, and the author would check their own work.

## Consequences

**Positive:** one kind of session; five fewer settings; code lives with the research it serves; nothing extra to install.

**Negative:** we own the quality of one more role. The discipline for large software is lost inside the application. Work already done on `code_delegate` is discarded.

## To settle in the detailed analysis

1. Real tasks to measure the analyst against: a fit, a figure, a unit error to find, a small simulation. Compare it with the conversation agent alone; delegating cost about 6.6 times the tokens in the one sample of ADR-0012.
2. Whether it runs cells itself or only proposes them.
3. Whether it may add a package, or only ask for it (ADR-0061).
4. Isolation of what it runs (ADR-0042).
5. Whether a project folder under git gets anything from the application.

## First version

The simplest choice that can be changed later (2026-12-23). None of it changes a decision above.

- **The analyst has the tools of notebooks and scripts and nothing else:** it reads, changes and runs them in the project's environment. It has no shell and installs nothing; a package it lacks is something it reports.
- **It runs cells itself (point 2),** and the person is asked for each change and each run in the dialogs of the conversation, by the rules of ADR-0052. With nobody to ask, the answer is no.
- **Equations and sources come in its brief.** It cannot search the library yet (decision 3).
- **Its results are written in the report's `nextStep`,** with the file or cell that produced them, because the report has no field for values.
- **`code_delegate` stays,** with `GS_GENTLE_PI`, as decision 7 is only proposed. The code mode of a session (`GS_SESSION_KIND`) is gone with decision 6.

Not measured: the tasks of point 1.

## Review of what was only proposed (2026-12-25)

The maintainer asked which proposed decisions can be built and add value. Decisions 2, 5 and 8 needed no building: 2 is how the role already works (each change and run is shown, ADR-0052), 5 restates ADR-0016 decision 3, 8 is a policy. Decision 3 gives the most for the least: every analysis that takes an equation or a parameter from a paper, with tools that already existed; it is built. Decision 4 is built as instructions and as what the report must name; the application does not yet check by itself that a known case was run. Decision 7 is not built: `code_delegate` works and the *First version* keeps it, so removing it is asked of the maintainer and not decided here.

## Decision 7, 2026-12-28

Removed: `code_delegate`, the read-only tools it gave to the other process, its brief, and `KINQUIRIA_GENTLE_PI`, `KINQUIRIA_CODE_MODEL`, `KINQUIRIA_CODE_THINKING` and `KINQUIRIA_GROUNDING_*`. Why:

- **Nobody can reach it.** It needed a program installed by hand and a path in an environment variable. No screen offers it, and in the application no trial ever used it.
- **It costs on every request.** Its description went to the model with each one.
- **It worked outside the rules of the rest.** It was a process of its own, with its own models and no question to the person about each change (ADR-0052).

The analyst writes the code of the study. A program with its own repository is left to the person's tools (decision 8).
