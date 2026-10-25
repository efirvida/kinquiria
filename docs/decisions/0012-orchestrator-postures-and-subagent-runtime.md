# ADR-0012 — One orchestrator, verification postures, blind panels, gentle-pi as a subprocess and pi-subagents behind an adapter

**Date:** 2026-10-25
**Status:** Proposed (design intent only; nothing implemented or measured)
**Implementation (2026-10-25):** Partial: `scout` and `verifier` definitions in `packages/harness/agents/`, report validators in `packages/core/src/subagent.ts`. Not done: orchestrator system prompt, `worker`, `writer`, `critic`, `judge`, panels, the runtime adapter, the gentle-pi subprocess. No subagent has ever been loaded or run.
**Supersedes:** —
**Related:** [ARCHITECTURE.md](../../ARCHITECTURE.md) D5, D8, P11, §7.4, §9; [ADR-0001](0001-scoped-versioned-checks.md)

## Context

The architecture fixes one orchestrator plus verification postures (D5, §9) and composes gentle as the code harness of *code subjects* (D8, §7.4). The harness package lost both: it has tools, `scout`, `verifier`, one skill and one prompt, but no orchestrator prompt, no way to run a subagent and no path to gentle.

Three forces make this a decision:

- **Pi core has no subagents.** Pi 1.4.0 ignores the `pi.subagents.agents` manifest key. Something must run children, notify the parent and let a child ask the parent.
- **P11 forbids forking, vendoring or patching.** That constrains both how gentle-pi is used and how a subagent runtime is obtained.
- **Different points of view on the same analysis.** Separate review (A2) needs reviewers that do not see the author's rationale, and someone who compares them without deciding the truth.

OpenScience (an OpenCode fork, Apache-2.0, reviewed 2026-10-25) adds one load-bearing warning: *"No mandatory planner/checker/critic sequence … or verifier gate for every answer"*; a component earns its place by measurement.

## Decision

1. **One orchestrator.** The user talks only to the Pi parent session, driven by our system prompt. It plans, delegates by A1 (context budget), A2 (review separation) or A3 (real parallelism), synthesizes and delivers. A role existing is not a reason to delegate.
2. **Postures, not jobs.** `scout` (read-only exploration), `worker` (bounded extraction or computation on a declared surface), `writer` (synthesis that introduces no new claims), `verifier` (evidence) and `critic` (method). A posture is added to the package when a real task needs it.
3. **Blind panels and a judge, on demand.** `verifier` and `critic` can run as a panel: N instances, fresh context, the brief without the author's rationale, a different model family where available. A `judge` compares the panel and maps agreement, disagreement and possibly correlated error. The judge decides nothing about truth: each review stays in the ledger as its own check (ADR-0001), disagreement is retained. Panels are used for claims that matter and for final writing, never as a gate on every answer.
4. **Review findings have a lifecycle.** `open → addressed → confirmed`, where `confirmed` requires a later, separate review pass. A fix is never closed by the fixer's assertion.
5. **Writing is a flow, not an agent.** Drafting the work after the research is a prompt and skill that use `writer` over `packages/writing`, then a blind panel on fidelity, then the judge, then the owner.
6. **gentle-pi runs as a separate Pi process.** For a code subject, the orchestrator launches `pi` with gentle-pi inside that subject's repository, with a brief, and receives a file handoff plus gentle's review receipt, which enters the ledger as part of a `Run`. gentle-pi is never loaded into our session, so its orchestrator prompt, its updates and any future TUI of ours do not interfere.
7. **pi-subagents as a pinned dependency behind a thin adapter.** Our code calls our adapter (launch, background, wait, notify, child-to-parent query, per-agent model, fresh context), never pi-subagents directly. If pi-subagents is abandoned, blocks us, or the project outgrows it, the adapter is reimplemented by our own minimal runtime (option C) without touching the postures or the tools.

## Options considered

### Option A — Fork pi-subagents now

- **Pros:** full control; no dependence on its maintainers.
- **Cons:** about 302 files and 15k lines of TypeScript to own; it leans on Pi internals (embedded SDK, detached runner, tool activation), so every Pi release becomes our work.
- **Rejected because:** it breaks P11 for a risk that MIT already covers: the fork can be taken from the last release the day it is needed.

### Option B — pi-subagents pinned, behind an adapter (chosen)

- **Pros:** background jobs with native parent notification, `bg_wait`, child-to-parent channel, per-agent model, fresh context, parallel runs and `external-cli` runners already exist; general-purpose, MIT; Feynman composes it for research.
- **Cons:** a large external dependency; its docs target Pi 0.86.1+ and compatibility with Pi 1.4.0 is not verified.
- **Chosen because:** least work now, P11 respected, and the adapter keeps the exit to C short.

### Option C — Our own minimal runtime now

- **Pros:** small and shaped to our needs, no coupling.
- **Cons:** weeks of work repeating what exists.
- **Rejected for now because:** nothing yet shows pi-subagents cannot serve. It remains the planned exit.

### Option D — gentle-pi's subagent runtime

- **Rejected because:** it is part of a separate project oriented to software development, and using it would tie our session to its orchestrator. Its background-job and parent-notification design is kept as a reference only.

### Option E — Load gentle-pi in the same session

- **Rejected because:** two orchestrator prompts collide, and gentle-pi's development would affect ours.

## Consequences

### Positive

- The user has one interlocutor; delegation stays demand-driven.
- Blind panels give several independent-by-construction views without a global verdict.
- gentle-pi, pi-subagents and Pi update on their own schedules.

### Negative

- Panels multiply model cost; their benefit is a hypothesis to measure, not a given. Separate contexts and model families do not guarantee independence.
- The adapter is one more layer, and it can drift from pi-subagents' behaviour.
- A gentle-pi subprocess means one more process, its own model configuration and its own failure modes to surface.
- Until a spike runs, every runtime property above is read from documentation, not observed.

### Neutral

- Exit to C is a planned path, triggered by abandonment, a blocking incompatibility or a need pi-subagents cannot meet.

## Compliance

Complies with D5, D8, P11 and ADR-0001. Refines ARCHITECTURE.md §9 (adds the `judge`, blind panels and the finding lifecycle; writing as a flow) and §7.4 (gentle-pi as a subprocess). Acceptance requires a spike on Pi 1.4.0 that observes: a background `scout` notifying the parent; two blind `verifier`s on different models; a child querying the parent; gentle-pi launched as a subprocess returning a handoff.
