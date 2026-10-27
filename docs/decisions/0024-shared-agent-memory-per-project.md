# ADR-0024 — Agents share one conversation memory per project, backed by Engram

**Date:** 2026-10-26
**Status:** Accepted (intent; architecture only, no spike run)
**Implementation:** none.
**Supersedes:** [ADR-0013](0013-desktop-workbench.md) decision 8, the part that says Engram is only an optional bridge for notes. The rest of decision 8 stands: notes stay files in `notes/`.
**Related:** [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md); [ADR-0014](0014-agent-access-to-workspace-knowledge.md); ARCHITECTURE.md §14.1, §22

## Context

The person talks to the agent; the agent should remember what was discussed, decided and tried, without being told again. Today gentle-pi keeps this kind of memory in Engram (`~/.engram/engram.db`), but only for code sessions. Our other agents (orchestrator, `scout`, `worker`, `critic`, `writer`) start each task without it.

Two different things were being mixed:

- **Notes** are the person's annotations. They are durable files that must outlive any tool (ADR-0013 D7).
- **Agent memory** is what the agents learned from conversations with the person: preferences, decisions, dead ends, where things are. It serves the interaction, not the research record.

Load-bearing constraints:

- Memory must never cross projects.
- The predecessor dropped Engram because its absence failed silently (ARCHITECTURE.md §22).
- Blind agents (`verifier`, `critic` in a panel, ADR-0012 decision 3) must stay independent of the author's context.

## Decision

1. **Agent memory is its own store, distinct from notes.** Notes are not copied into it by default and it is never read back as a note. No agent memory becomes a claim or evidence; the ledger is still the only record of research.
2. **Engram is the backing store, accessed by every non-blind agent.** The workbench server runs the one adapter (CLI or HTTP, a separate process, behind an interface). Every agent gets the same tools through the harness: `memory_search`, `memory_get`, `memory_save`, with capped results like ADR-0014's workspace tools. The same store serves gentle-pi code sessions, so what was said to the orchestrator is findable by the coding agent and the reverse.
3. **One project, one memory.** Every call carries the project id and the adapter refuses a call without it. Engram's project field is set from the workbench project, never from a model-supplied argument. There is no cross-project query and no global scope.
4. **Blind agents get no memory tools.** A posture task marked blind (verifier or critic in a panel, and the judge's inputs) is launched without `memory_*`, the same way it is launched without the author's rationale.
5. **Writes are bounded and visible.** An agent saves a short observation with a type and a topic key. The person can list, edit and delete memories in the UI. Saving never blocks a turn.
6. **Unavailability is visible.** If Engram is missing or stopped, the agent says so in the trace and the UI shows memory as unavailable. Nothing falls back silently to "no memory".
7. **Memory is advisory.** An agent that relies on a memory for a factual claim about the research must verify it against the ledger or the library; a memory is never cited as evidence.

## Options considered

### Option A — Keep Engram as a notes bridge only (ADR-0013 D8)
- **Pros:** no new coupling.
- **Cons:** the orchestrator and subagents have no continuity; the person repeats context.
- **Rejected because:** it does not meet the requirement.

### Option B — Our own memory tables in the ledger
- **Pros:** one store, no external process.
- **Cons:** the predecessor's SMS grew to ten tables; the ledger would hold non-research data and mix it with the record; gentle-pi would still use Engram, giving two memories.
- **Rejected because:** two memories split what the person said to different agents, and the ledger should stay the research record.

### Option C — Engram per project, shared by all non-blind agents
- Chosen. Costs: one external dependency, whose licence was not confirmed (process separation keeps it out of the distribution).

### Option D — One global memory across projects
- **Rejected because:** it leaks one research project into another.

## Consequences

### Positive
- The person's conversations accumulate across agents and across code sessions.
- The failure mode of the predecessor is addressed by a visible unavailable state.

### Negative
- A third-party process to install, version and monitor.
- Memories can be wrong or stale; decision 7 limits the harm but does not remove it.
- Per-project isolation depends on the adapter setting the project correctly; it needs a test with two projects.

### Neutral
- Notes and memory stay separate; a person can still promote a memory to a note by hand.

## Compliance

Complies with D7 (notes outlive tools) and ADR-0012 (blind panels). Amends ADR-0013 decision 8. Acceptance needs a spike: two projects with one Engram, a search from each that returns nothing of the other; a blind verifier whose tool list has no `memory_*`; Engram stopped, with the unavailable state shown.
