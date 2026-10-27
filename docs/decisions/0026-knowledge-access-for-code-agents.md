# ADR-0026 — The orchestrator briefs the coding agent with exact access to the knowledge bases

**Date:** 2026-10-26
**Status:** Accepted (intent; architecture only, no spike run)
**Implementation:** none. Library retrieval (`library_retrieve`, ADR-0007), online discovery (`discover_*`) and workspace tools (ADR-0014) exist in `packages/harness`; nothing yet gives them to a gentle-pi subprocess.
**Supersedes:** —
**Related:** [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md) decision 7; [ADR-0007](0007-grounded-retrieval.md); [ADR-0018](0018-semantic-retrieval-accelerator.md); [ADR-0014](0014-agent-access-to-workspace-knowledge.md); [ADR-0024](0024-shared-agent-memory-per-project.md); [ADR-0025](0025-project-descriptor.md)

## Context

When something must be built, the orchestrator launches gentle-pi as a separate process (ADR-0012 decision 7), or talks to gentle-pi's own orchestrator. Left alone, the coding agent researches by itself or invents solutions the project's knowledge already answers. The person does not talk to it directly in most cases, so the instructions must come from the orchestrator and be exact.

## Decision

1. **Order of sources, stated in every brief.** (1) project memory ([ADR-0024](0024-shared-agent-memory-per-project.md)); (2) the library via retrieval (RAG, with embeddings inside it per ADR-0018) and workspace tools; (3) online bibliographic search, only when the first two return `no_evidence` or `degraded`; (4) its own reasoning, labelled as such, last. The agent reports which tier answered.
2. **The tools are given, not described.** The knowledge tools are served to the gentle-pi process as an MCP server run by the workbench server for that project, exposing `library_retrieve`, `workspace_search/read/neighbors`, `discover_search` (read-only search, no import), `memory_search/save`, `project_describe`. The server is bound to one project, so memory and libraries cannot cross projects. gentle-pi gets no write access to the ledger or libraries; results come back through the file handoff as now.
3. **The brief is generated, not free text.** The orchestrator builds it from a template: task, the rendered project brief ([ADR-0025](0025-project-descriptor.md)), the tool list with one-line usage each, the order of decision 1, what to return, and the rule "do not search the web or guess when a tool above answers". The same template is used when the counterpart is gentle-pi's orchestrator, which relays it to its subagents.
4. **Use is checkable.** The handoff lists the tool calls and ids and revisions read. A task that claims library facts with no retrieval call is flagged to the orchestrator, visible in the trace.
5. **Unavailable tools are said so.** If the server cannot start, the brief states which tools are missing; the agent must not substitute web search silently.

## Options considered

### Option A — Rely on gentle-pi to find the tools
- **Rejected because:** it did not know they exist and researches on its own.

### Option B — Paste retrieved passages into the brief
- **Pros:** no tool wiring.
- **Cons:** the orchestrator guesses what is needed; stale and large.
- **Rejected because:** the coding agent must pull what it needs (ADR-0014).

### Option C — Per-project MCP server plus a generated brief
- Chosen. Costs: a server per run and a brief template to maintain.

### Option D — Load our tools into gentle-pi as a Pi package
- **Rejected because:** P11 and ADR-0012 keep gentle-pi unmodified and its session separate.

## Consequences

### Positive
- The coding agent starts with precise tools and a source order; less invention, less web search.

### Negative
- One more process per run, and a brief template that needs tests.
- Compliance with the order is requested and audited, not enforced.

### Neutral
- Direct use of gentle-pi by a person is outside this record.

## Compliance

Complies with ADR-0012 (subprocess, file handoff), ADR-0007 (`no_evidence`/`degraded` keep their meaning) and P11. Acceptance needs a spike: a coding task whose answer is in the library, solved with one retrieval call and no web search.
