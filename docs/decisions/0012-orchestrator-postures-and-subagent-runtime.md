# ADR-0012 — One orchestrator, verification postures, blind panels, gentle-pi as a subprocess and pi-subagents behind an adapter

**Date:** 2026-10-25
**Status:** Accepted design intent (acceptance spike passed 2026-10-25; one sample per case, see below)
**Amended (2026-12-23):** decision 8 took its planned exit to a runtime of our own. pi-subagents ran each helper as a separate process, which has neither the keys nor the models that the application keeps in memory, so in the application no helper could start. Helpers are now sessions inside the application (`packages/harness/src/delegation/helper-runtime.ts`, `packages/driver/src/helpers.ts`) and the package is no longer used. The blind panel, the budgets, the single repair and the rule on repeats are kept. Decision 2 is replaced by [ADR-0078](0078-seven-roles-and-one-setting-for-each.md). What follows about pi-subagents is the record of the first runtime.

**Implementation (2026-10-25):** Built and tested with fakes:

- **Orchestrator:** its prompt, and the tools `delegate`, `delegate_wait`, `delegate_reply`, `review_panel`, `code_delegate` and `ledger_record_checks`, in `packages/harness/src/delegation/` and `extensions/delegation.js`.
- **Postures:** the six agents in `packages/harness/agents/`, each with its exact report schema in `packages/core/src/subagent.ts`.
- **Runtime:** the pi-subagents adapter; one repair on the same child run; no relaunch without a person's confirmation; a per-child token cap.
- **Thinking:** child-side `raise_thinking`.
- **Findings lifecycle:** `FileLedger.findings()` with the `ledger_findings` tool.

Live evidence comes from one container run (October 2026) with GLM and Qwen models of one provider, NaN:

- **Passed:** loading, gentle-pi as a subprocess, and refusing to record checks without a UI.
- **Failed:** delegation, the panel and the thinking audit. Children's reports did not conform, and the run went over its budget (at least 386,561 tokens, against about 300,000 allowed).

A rerun after the conformance fix (`409402f`) stayed within its budget (93k of 150k tokens):

- **Passed:**
  - delegation to `scout` (one launch, no repair, a valid report);
  - two blind verifiers with valid reports and no parent marker in their context;
  - recording their checks and reading them back with `findings()`.
- **Failed:** the `judge` was launched without a model, and the thinking audit could not find its configuration after a `Task:` label.

Both were fixed in `d2ff789`. A final run (100k tokens, watchdog not tripped) **passed**:

- the thinking audit (`thinkingRaised` collected from our audit file);
- a full blind panel whose judge completed with a validated report;
- recording the panel's checks and reading the findings back.

Since `250cef2` the orchestrator prompt is added only where `delegate` is active. Whether children receive it has not been measured live: the observer's earlier marker always matched, a false positive that has been corrected. The runtime properties were first observed in the acceptance spike, whose results are below.
**Supersedes:** —
**Related:** [ARCHITECTURE.md, the agent](../../ARCHITECTURE.md#the-agent); [ADR-0016](0016-ledger-and-code-harness.md); [ADR-0001](0001-scoped-versioned-checks.md)

## Context

The first design fixes one orchestrator plus verification postures, and composes gentle as the code harness of *code subjects*, repositories kept apart from the research (ADR-0016). The harness package lost both: it has tools, `scout`, `verifier`, one skill and one prompt, but no orchestrator prompt, no way to run a subagent and no path to gentle.

Three forces make this a decision:

- **Pi core has no subagents.** Pi 1.4.0 ignores the `pi.subagents.agents` manifest key. Something must run children, notify the parent and let a child ask the parent.
- **A standing rule of the project: no dependency is forked, vendored or patched.** That constrains both how gentle-pi is used and how a subagent runtime is obtained.
- **Different points of view on the same analysis.** Separate review needs reviewers that do not see the author's rationale, and someone who compares them without deciding the truth.

OpenScience (an OpenCode fork, Apache-2.0, reviewed 2026-10-25) adds one load-bearing warning: *"No mandatory planner/checker/critic sequence … or verifier gate for every answer"*; a component earns its place by measurement.

## Decision

1. **One orchestrator that does no domain work.** The user talks only to the Pi parent session, driven by our system prompt. Delegation is decided by the **kind** of task, not by an estimate of whether it is simple or heavy: every task inside a posture's charter is delegated to that posture. The orchestrator itself does only conversation, planning, synthesis, direct ledger queries, and tasks no posture covers. This replaces, for posture tasks, the admission test of the first design, which delegated only for one of three reasons: the task would read far more context than the parent needs, the review needs a separate context, or the branches are truly parallel. The last two still decide panels and parallel fan-out.
2. **Postures, not jobs.** `scout` (read-only exploration), `worker` (bounded extraction or computation on a declared surface), `writer` (synthesis that introduces no new claims), `verifier` (evidence) and `critic` (method). A posture is added to the package when a real task needs it.
3. **Blind panels and a judge, on demand.** `verifier` and `critic` can run as a panel: N instances, fresh context, the brief without the author's rationale, a different model family where available. A `judge` compares the panel and maps agreement, disagreement and possibly correlated error. The judge decides nothing about truth: each review stays in the ledger as its own check (ADR-0001), disagreement is retained. Panels are used for claims that matter and for final writing, never as a gate on every answer.
4. **One definition per posture, thinking level per task.** No posture is duplicated per thinking level. The orchestrator sets the initial level on each launch (pi-subagents' `:level` model suffix). Postures allowed to do so may raise their own level with a recorded reason, through a tool of ours over Pi's `setThinkingLevel`; they never lower it and never exceed the configured ceiling (`maxThinking`).
5. **Review findings have a lifecycle.** `open → addressed → confirmed`, where `confirmed` requires a later, separate review pass. A fix is never closed by the fixer's assertion.
6. **Writing is a flow, not an agent.** Drafting the work after the research is a prompt and skill that use `writer` over `packages/writing`, then a blind panel on fidelity, then the judge, then the maintainer.
7. **gentle-pi runs as a separate Pi process.** For a code subject, the orchestrator launches `pi` with gentle-pi inside that subject's repository, with a brief, and receives a file handoff plus gentle's review receipt, which enters the ledger as part of a `Run`. gentle-pi is never loaded into our session, so its orchestrator prompt, its updates and any future TUI of ours do not interfere.
8. **pi-subagents as a pinned dependency behind a thin adapter.** Our code calls our adapter (launch, background, wait, notify, child-to-parent query, per-agent model, fresh context), never pi-subagents directly. If pi-subagents is abandoned, blocks us, or the project outgrows it, the adapter is reimplemented by our own minimal runtime (option C) without touching the postures or the tools.

## Scout child tool boundary

A child is a separate Pi session, not a view of the parent's tools. Its agent `tools` is a complete allowlist and its explicit `extensions` list supplies the implementations. The former scout definition loaded no discovery extension, named no discovery tools and forbade database searches. Loading the parent's harness could not supply those missing child tools.

The scout now loads discovery, library, ledger and workspace extensions plus the scout-only capability extension (`src/delegation/scout.ts`). Its closed tool-name allowlist is mirrored in `agents/scout.md` and checked for drift in the offline delegation tests. Library and workspace tools are explicitly active at child startup, including tools registered with `defaultActive: false`: the Claude bridge snapshots declarations when its session opens, so activation on a later `capability_describe` turn is not sufficient. `capability_search` and `capability_describe` use only the scout's permitted catalog; they cannot enable imports, expansion, document acquisition or library writes. A child-side `tool_call` gate also rejects tools outside the charter, including the Claude bridge's `mcp__custom-tools__<name>` spelling.

“Read-only literature exploration” permits provider requests and retention of discovery runs and independent screening proposals through `discover_screen`. It does not permit admission of sources, manual relevance judgments through `discover_judge`, changes to a person's judgments, ledger/library writes or document downloads. Search results are pointers, not established support. The scout still returns the existing pointer-based ScoutReport.

| Posture | Declared tool loadout |
| --- | --- |
| scout | `read`, `grep`, `find`, `ls`; `capability_search`, `capability_describe` over the closed catalog; `ledger_lineage`, `ledger_impact`, `ledger_stale`, `ledger_drift`; `discover_run`, `discover_get`, `discover_screen`, `discover_status`, `discovery_search`; library listing, cross-library search, reference tree, keyword groups/candidates, author proposals, bibliometrics, networks/export, retrieval, candidates and acquisition **planning only**; `workspace_search`, `workspace_read`, `workspace_neighbors`. No shell, edits, file writes, import, expansion or download. |
| worker (unchanged) | `read`, `grep`, `find`, `ls`, `bash`, `raise_thinking`; computation remains limited by the brief. |
| writer (unchanged) | File reads/searches, capability discovery, the four ledger reads above, `writing_build`, `raise_thinking`. |
| verifier (unchanged) | File reads/searches, capability discovery, the four ledger reads above, `evidence_verify_locator`, `raise_thinking`. |
| critic (unchanged) | File reads/searches, capability discovery, the four ledger reads above, `raise_thinking`. |
| judge (unchanged) | `read` of the supplied panel reports. |

The runtime may supply `structured_output` for report submission and `contact_supervisor` for upward questions; neither grants research-record write authority. Siblings retain their existing lazy capability activation over their registered extensions; the table lists their declared tools, not a new enforcement boundary. This scout-specific policy does not narrow or broaden sibling capability catalogs or the parent's native-tool bridge.

## Options considered

### Option A — Fork pi-subagents now

- **Pros:** full control; no dependence on its maintainers.
- **Cons:** about 302 files and 15k lines of TypeScript to own; it leans on Pi internals (embedded SDK, detached runner, tool activation), so every Pi release becomes our work.
- **Rejected because:** it breaks the rule against forks for a risk that MIT already covers: the fork can be taken from the last release the day it is needed.

### Option B — pi-subagents pinned, behind an adapter (chosen)

- **Pros:** background jobs with native parent notification, `bg_wait`, child-to-parent channel, per-agent model, fresh context, parallel runs and `external-cli` runners already exist; general-purpose, MIT; Feynman composes it for research.
- **Cons:** a large external dependency; its docs target Pi 0.86.1+ and compatibility with Pi 1.4.0 is not verified.
- **Chosen because:** least work now, no fork, and the adapter keeps the exit to C short.

### Option C — Our own minimal runtime now

- **Pros:** small and shaped to our needs, no coupling.
- **Cons:** weeks of work repeating what exists.
- **Rejected for now because:** nothing yet shows pi-subagents cannot serve. It remains the planned exit.

### Option D — gentle-pi's subagent runtime

- **Rejected because:** it is part of a separate project oriented to software development, and using it would tie our session to its orchestrator. Its background-job and parent-notification design is kept as a reference only.

### Option E — Load gentle-pi in the same session

- **Rejected because:** two orchestrator prompts collide, and gentle-pi's development would affect ours.

### Delegation — by estimated difficulty (gentle-pi's rule) or by the three reasons of the first design only

- **Pros:** cheap and fast for small tasks; the orchestrator keeps the conversation's context. OpenScience measured this direction favourably on execution benchmarks.
- **Cons:** the orchestrator does domain work with a generic prompt; behaviour depends on a difficulty guess; authorship of each activity is less clear.
- **Rejected because:** the maintainer prefers specialized postures doing domain work and a lean orchestrator. The cost (one session start per delegation, briefs replacing conversation) is accepted and must be measured in the spike.

### Thinking level — one posture definition per level

- **Rejected because:** it multiplies agents for a parameter pi-subagents already accepts per launch.

## Consequences

### Positive

- The user has one interlocutor; the orchestrator stays lean and every domain activity has an author with a declared posture.
- One `worker` covers a commit at low thinking and reading an article at high thinking.
- Blind panels give several independent-by-construction views without a global verdict.
- gentle-pi, pi-subagents and Pi update on their own schedules.

### Negative

- Delegating every posture task adds a session start and a brief to tasks the orchestrator could have answered in seconds; tightly conversational tasks may need a brief longer than the task.
- Self-raised thinking is unobserved: whether `setThinkingLevel` takes effect mid-session inside a pi-subagents child is unknown.
- Panels multiply model cost; their benefit is a hypothesis to measure, not a given. Separate contexts and model families do not guarantee independence.
- The adapter is one more layer, and it can drift from pi-subagents' behaviour.
- A gentle-pi subprocess means one more process, its own model configuration and its own failure modes to surface.
- Until a spike runs, every runtime property above is read from documentation, not observed.

### Neutral

- Exit to C is a planned path, triggered by abandonment, a blocking incompatibility or a need pi-subagents cannot meet.

## Acceptance spike (2026-10-25)

Pi 1.4.0, pi-subagents 0.82.1, gentle-pi 4.3.0, in the dev container; models `nan/glm5.3-flash` and `nan/qwen3.6` at low or medium thinking; 189,318 reported tokens in total. All seven cases passed, each once:

| Case | Observed | Limit, and what it changes here |
| --- | --- | --- |
| Background `scout` | `bg_wait` returned and the parent received the child's answer | — |
| Blind panel | Two fresh `verifier`s, GLM and Qwen, in parallel; both refuted the planted claim with the same quote; a parent-only marker was in the parent's context and absent from both children's | Checked at Pi's context-message level, not on the wire. Both families came from one provider (NaN) |
| Child asks parent | `contact_supervisor` → correlated parent reply → child continued | Parent spent 83k tokens, mostly re-reading pi-subagents guides and recovering from malformed calls. **The adapter must expose a small, exact interface; the orchestrator must not learn pi-subagents' schema at run time** |
| gentle-pi subprocess | A plain spawned `pi -e gentle-pi` wrote the code and a file handoff; the parent read both; no gentle-shell configuration needed | The `external-cli` runner was not tried; gentle-pi's review lifecycle was not exercised |
| Thinking per launch | One `worker` ran at low and at medium, seen at Pi's request boundary | — |
| Self-raised thinking | `raise_thinking` moved a child from low to medium on its next turns | pi-subagents' result metadata still reports the launch level. **Self-escalation must be recorded by our tool, not read from pi-subagents** |
| Delegation cost | Same one-read question: direct 1,503 tokens / 38 s; delegated 9,980 / 41 s | About 6.6× tokens and the same wall time, one sample. The cost decision 1 accepts is real |

A setup mistake in the spike (npm walking up to the container volume's root manifest) was found and reverted; it touched no host file.

## Compliance

Complies with ADR-0016, ADR-0001 and the rule against forks. Amends the first design, where "the role exists" was never a reason to delegate: posture tasks are delegated by kind, and it becomes a sufficient reason when the task falls inside that posture's charter. Adds the `judge`, blind panels, the finding lifecycle, per-task thinking and writing as a flow, and makes gentle-pi a subprocess. Acceptance requires a spike on Pi 1.4.0 that observes: a background `scout` notifying the parent; two blind `verifier`s on different models; a child querying the parent; gentle-pi launched as a subprocess returning a handoff; one `worker` launched at two thinking levels; a child raising its own level within the ceiling; and the cost of delegating a small posture task compared with the orchestrator doing it.
