# ADR-0026 — The orchestrator briefs the coding agent with exact access to the knowledge bases

**Date:** 2026-10-26
**Status:** Superseded by [ADR-0077](0077-an-analysis-role-instead-of-a-programming-agent.md) where it names a programming agent: its tools and its brief were removed on 2026-12-28. The order of where to look for an answer stays, in the agent's own rules.
**Implementation (2026-10-26):** mostly built before this record, by #186: `code_delegate` (`packages/harness/src/delegation/code.ts`) launches gentle-pi with the grounding pack `extensions/grounding.js`, bound to the research workspace through `GS_GROUNDING_*` variables (`workspace_search`, `workspace_read`, `library_retrieve`, `ledger_lineage`, `ledger_findings`, `discovery_search`, `propose_change`), plus an appended grounding brief. Added now: the memory tools of ADR-0024 in the pack, the order of decision 1 in the brief, and the project's brief (ADR-0025) appended after it. Not built: the task part of decision 3 is still the orchestrator's free text (the grounding and project briefs around it are fixed), and decision 4's audit of tool use in the handoff. Not observed live with gentle-pi.
**Supersedes:** —
**Related:** [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md) decision 7; [ADR-0007](0007-grounded-retrieval.md); [ADR-0018](0018-semantic-retrieval-accelerator.md); [ADR-0014](0014-agent-access-to-workspace-knowledge.md); [ADR-0024](0024-shared-agent-memory-per-project.md); [ADR-0025](0025-project-descriptor.md)

## Context

When something must be built, the orchestrator launches gentle-pi as a separate process (ADR-0012 decision 7), or talks to gentle-pi's own orchestrator. Left alone, the coding agent researches by itself or invents solutions the project's knowledge already answers. The person does not talk to it directly in most cases, so the instructions must come from the orchestrator and be exact.

## Decision

1. **Order of sources, stated in every brief.** (1) project memory ([ADR-0024](0024-shared-agent-memory-per-project.md)); (2) the library via retrieval (RAG, with embeddings inside it per ADR-0018) and workspace tools; (3) online bibliographic search, only when the first two return `no_evidence` or `degraded`; (4) its own reasoning, labelled as such, last. The agent reports which tier answered.
2. **The tools are given, not described.** They are the grounding pack, a Pi extension of ours that `code_delegate` loads into the gentle-pi process next to gentle-pi, which stays unmodified. Its paths come from environment variables set by our code, never from the model, so memory and libraries cannot cross projects. It exposes `memory_search/get/save`, `library_retrieve`, `workspace_search/read`, the read-only ledger queries, `discovery_search` (read-only search, no import) and `propose_change`. gentle-pi gets no write access to the ledger or libraries; results come back through the file handoff as now. An MCP server is needed only for a counterpart that is not a Pi process.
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
- **Pros:** works with any agent that speaks MCP.
- **Cons:** one more server per run; `code_delegate` starts Pi with `--no-mcp`.
- **Rejected for now because:** the counterpart is a Pi process, and an extension loaded beside gentle-pi does the same with no server. Revisit for a non-Pi code agent.

### Option D — A Pi extension of ours, loaded beside gentle-pi in its process
- Chosen (built by #186). gentle-pi is not forked, patched or loaded into our session (ADR-0012); our extension is a separate file passed with `-e`.

## Consequences

### Positive
- The coding agent starts with precise tools and a source order; less invention, less web search.

### Negative
- A brief template that needs tests, and an extension that must keep working across gentle-pi and Pi updates.
- Compliance with the order is requested and audited, not enforced.

### Neutral
- Direct use of gentle-pi by a person is outside this record.

## Compliance

Complies with ADR-0012 (subprocess, file handoff), ADR-0007 (`no_evidence`/`degraded` keep their meaning) and the rule against forks. Acceptance needs a spike: a coding task whose answer is in the library, solved with one retrieval call and no web search.

## Update (2026-10-28): the retrieval tool must be active from the start

Measured with a real agent (see ADR-0018): a provider bridge that snapshots the tool list when the session opens (`pi-claude`; `delegation/scout.ts` already works around it for scouts) never sees a tool activated later by `capability_describe`. With `library_retrieve` exposed lazily the agent called it in 0 of 24 turns and fell back to `library_sources` (a title filter, always active) and to its own knowledge, once telling the person that the library had no sources on a topic it covers. `library_retrieve` is now active from the start, like `library_sources` (ADR-0027): in the order of sources of decision 1 it is the first tier after project memory, so it cannot depend on being discovered. The same limit applies to every other lazily exposed tool under that provider; reviewing which tools must be active from the start is open (issue filed). The agent still answered some general questions of the field from memory without consulting the library (8 of 24 turns), and the cause was found later the same day: **the Claude bridge forwards none of the system prompt Pi builds** (`pi-claude-bridge` uses the `claude_code` preset and appends only skills and opt-in hooks), so the project brief, the workspace guidance and every wording change made to them never reached the model; asked to quote them it answered NOT PRESENT, while Pi's own copy was complete. What does reach the model is a message of the turn (`before_agent_start` `message`). A short grounding rule (`GROUNDING_RULE`, 297 characters: before answering from memory any question about the project's field or its sources, call `library_retrieve` first with the question as asked and an English version in `queries`; say so when the library was not consulted) is now sent both first in the system prompt and as a message, only when the project has libraries. Measured with a real agent (cold mode, 7 scenarios x 3 repetitions, `claude-haiku-5-5`): retrieval called 16/24 -> 24/24, a gold source cited 8/18 -> 15/18, the two scenarios that skipped it (general questions of the field) 0/6 and 1/3 -> 6/6 and 3/3; the same rule only in the system prompt, which never reached the model, was a replicate of the baseline (17/24, 10/18). One model, one library, three repetitions, heuristic checks and one wording that was not tuned. Still open: the rest of the project brief (libraries, order of sources, descriptions) does not reach the model through this bridge either; sending it as a message once per session, or widening what the bridge forwards, is a decision of the maintainer (issue filed).

Update 2026-10-28 (issue #242): the bridge builds its tool list once per user prompt (a fresh query), not once per session: a tool activated by `capability_describe` during an answer reaches the model from the next message, not within it (verified with a real agent). The other lazily exposed tools therefore get `capability_call({tool|capability, arguments})`, one always-active tool (491 characters) that runs a **read-only** capability's tool through Pi's `ctx.executeTool` (schema validation, hooks, session context); the read-only lazy tools are registered `exposure: "deferred"`. A tool that is not `readOnlyHint: true` is refused, so writes stay behind their own gates and are reachable only as themselves (from the person's next message under this bridge). Cold, 5 questions x 3 repetitions: a correct call to the lazy tool in 0/15 turns before, 7/15 after; the gold fact in the answer 7/15 -> 13/15. Making a first tier of read-only tools active (A) was not applied: the workspace pair would cost 2.3k characters per turn and `capability_call` already gave 3/3 on workspace questions. `library_retrieve` and `library_sources` stay active from the start.

The rest of the project brief (libraries, order of sources, descriptions) is now also sent as a hidden message once per session (`extensions/project.js`, issue #245): resent only when it changes, not duplicated in a resumed session; in the live check (`tests/live/retrieval-agent.mjs --reach`, 3 repetitions) the model quoted the brief, the `Libraries` line and the grounding rule back verbatim. Not covered: a compaction that drops the brief message is not detected, and the project `field` could not be checked because the demo project has none.

Update 2026-12-27: `capability_call` also runs a tool that is not read-only, once the model has described it in the session. The limit above left the agent unable to run code in the answer that found out how: with a real agent (`claude-haiku-5-5`), asked to fit a slope from a data file, it answered that the tool "will be there with your next message". It protected nothing, because the gates of a write are not in how it is called: the question to the person is asked by the tool itself, and what the project allows is checked by Pi's `tool_call` hooks, which run on nested calls too.

## Corrections (2026-12-10)

Found by the audit of this date against the code and the later records. The text above is kept as history.

- Checked in the code (2026-12-10): this record and ADR-0025 agree. In a research session the project brief reaches the model as a hidden message (`packages/harness/extensions/project.js`, `before_agent_start`, `display: false`), once per session.
- A code session is different: `code_delegate` passes the grounding brief and the project's brief only with `--append-system-prompt` (`packages/harness/src/delegation/code.ts`, `projectGrounding`), and ADR-0025's update of 2026-10-28 found that a provider bridge may forward none of the system prompt. **Decided (2026-12-10):** the code session's task message carries the grounding brief and the project's brief as well, as the research session does; a test checks that the message has both. Not observed live.
