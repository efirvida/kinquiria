# ADR-0016 — Ledger and code harness: two loops, one bridge; the oracle gates, the review informs

**Date:** 2026-10-25
**Status:** Accepted design intent (records what the first design of the architecture had settled: two loops and one bridge; issue #17)
**Implementation (2026-10-25):** gentle-pi runs as a separate Pi process in a code-subject repository (`packages/harness/src/delegation/code.ts`, ADR-0012 decision 7). This was observed live twice on 2026-10-25, on a trivial task: the process ended with code 0, wrote the code and a handoff file, and the parent read both; a repository that is also the research workspace was refused. The code sessions were given up later, and the receipt of their review with them ([ADR-0077](0077-an-analysis-role-instead-of-a-programming-agent.md)).
**Supersedes:** —
**Related:** [ADR-0001](0001-scoped-versioned-checks.md); [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md); [ADR-0013](0013-desktop-workbench.md) decision 17

## Context

Most scientific work contains software: an analysis, a simulation, a digitisation script. gentle (gentle-ai and gentle-pi) already governs code with tests, bounded changes and review. The ledger governs what the project believes. The obvious objection to composing them is **two authorities and two state models**: if gentle approves a change, does the project now believe its result?

The objection is answered by a fact in gentle's own code, which a future reader will not have read. The evidence was re-checked on 2026-10-25:

- **gentle's review gates are informational and never authorise delivery.** `gentle-ai/internal/cli/review_facade.go:74` (gentle-ai `eb79777b`): *"Gates are informational and unmanaged; ordinary repository policy decides delivery."* The review tool gentle-pi exposes to agents says the same: review outcomes never authorise commit, push, pull request or release.
- **gentle's review lenses are a frozen, software-specific set in code.** `gentle-pi/lib/review-triggers.ts:22-45` (gentle-pi `4.3.0-main.195b8d9`) declares `REVIEW_LENS` and `FULL_4R_LENSES = Object.freeze([RISK, RESILIENCE, READABILITY, RELIABILITY])`. The trigger signals at lines 39 and 58-60 are `LARGE_CHANGED_LINE_THRESHOLD = 400`, `executableChanged` and `hotPathChanged`. These are the right signals for code and meaningless for a manuscript or a claim.

## Decision

1. **Two loops, one bridge.**
   - The inner loop is a code subject: its own git repository, governed by gentle with its tests, its 4R review and its lineage.
   - The outer loop is the research: the ledger, governed by this project.
   - The bridge is the ledger's `Run`. A `Run` that executes code from a code subject records the repository, the base and candidate trees, the changed-paths digest, the environment digest and, when one exists, gentle's review receipt for that exact candidate.
2. **The ledger is the only epistemic authority.** gentle produces evidence about code, never a belief about the world. A review receipt enters the ledger as evidence about a candidate. It never changes a claim's status and never stands for a check of another dimension.
3. **The oracle gates, the review informs.** A mechanical oracle (a re-run, a checksum, a metric compared within declared tolerances) is what can gate an execution-reproduction result (ADR-0001).
   - A code review can find a bug that matters for the result, and that finding is evidence. A favourable receipt is not a pass of any dimension.
   - Review is advisory by default. A project policy may require it for a reusable deliverable or a declared risk; its absence then blocks only that use and changes no other outcome.
4. **gentle's lenses are not extended.** Domain review (methodological rigour, statistical validity, citation integrity) belongs to this project's `critic` posture and method skills, never to gentle's lens set. Extending that set would mean forking Go and TypeScript, which the project does not do, and would put the project's research integrity behind another project's release cadence.

## Options considered

### Option A — One authority: gentle's approval marks a result as trusted

- **Rejected because:** gentle itself says its gates are informational. Treating a code approval as a scientific verdict would invent an authority neither project claims, and would turn a global "verified" back on (ADR-0001).

### Option B — Rebuild code review inside this project

- **Rejected because:** it duplicates a working, maintained harness, against the rule of depending and not copying, and its software-specific triggers are exactly what code needs.

### Option C — Extend gentle's lenses with domain lenses

- **Rejected because:** the lenses are a frozen constant in code. Extending them needs a fork and couples this project to gentle's internals. The triggers do not apply to manuscripts or claims.

### Option D — Two loops bridged by a Run (chosen)

- **Pros:** each harness keeps its authority over what it can judge; gentle updates independently; code evidence becomes inspectable in the ledger.
- **Cons:** the bridge must be built and kept honest. A receipt has to be bound to the exact candidate that ran, or it says nothing about the result.

## Consequences

### Positive

- A research result that depends on code shows what was executed, whether it was reproduced and whether that code was reviewed. These are three separate answers.
- gentle-pi updates without any change to the ledger.

### Negative

- A receipt bound to the wrong candidate tree is misleading. Binding by tree identity is mandatory, not optional.
- Two review vocabularies coexist: gentle's 4R lenses for code, and this project's domain lenses for claims and method. Users must learn which applies where.

### Neutral

- A research with no code never touches the inner loop.

## Compliance

Complies with ADR-0001 and with the rule that no dependency is forked or patched; refines ADR-0012 decision 7 and ADR-0013 decision 17. Revisit if gentle's review ever claims authority over delivery, or if its lens set becomes extensible through a published contract.
