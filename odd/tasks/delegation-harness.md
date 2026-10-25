# Delegation in the harness: orchestrator, postures, panels, adapter (ADR-0012)

Objective: make `packages/harness` usable as a research orchestrator in Pi, implementing [ADR-0012](../../docs/decisions/0012-orchestrator-postures-and-subagent-runtime.md) and the lessons of its spike ([`experiments/agent-runtime-spike/`](../../experiments/agent-runtime-spike/README.md); read `run.mjs` and `observe.ts` there: they are working usage of pi-subagents 0.82.1, `raise_thinking` and a gentle-pi subprocess). No live model calls in this unit; the orchestrator runs a live end-to-end check afterwards.

## Allowed edit surfaces

packages/harness/**
packages/core/src/subagent.ts
packages/core/src/subagent.test.ts
odd/tasks/delegation-harness.md

## Ground rules

- **P11:** pi-subagents and gentle-pi are never vendored, forked or patched. pi-subagents `0.82.1` is a pinned *peer* (installed by the user as a Pi package, `pi install npm:pi-subagents@0.82.1`); gentle-pi is never a dependency at all. Do not add network-installed devDependencies; tests use fakes. Do not change `pnpm-lock.yaml`.
- **The adapter is the only code that knows pi-subagents.** The spike showed a parent burning 83k tokens learning pi-subagents' schema. The orchestrator model must see only our small, exact tools below, never `subagent`/`bg_wait`/`subagent_supervisor` instructions.
- Read pi-subagents 0.82.1's own docs before writing the adapter: `docs/extension-api.md` (in-process event-bus RPC, structured delegation API, runtime agent registration), `docs/agents.md`, `docs/tool-reference.md`, `docs/configuration.md`. A copy is installed in the dev-container volume at `/work/experiments/agent-runtime-spike/runtime/node_modules/pi-subagents` (read it with `sg docker -c 'docker run --rm --network none -v gs-work:/work --entrypoint cat gentle-science-dev /work/...'`), or `npm pack pi-subagents@0.82.1` into a scratch directory **outside the repo** and read it there. Do not install it into the repo.
- Follow the existing harness style (TypeScript in `src/`, thin `extensions/*.js` entry points loading `dist/`, tests next to sources, `extensions/*.test.mjs` for extension loading). Tests first for every unit of behaviour.
- Changes to the scientific record need a person's confirmation (existing pattern in the write tools); reading and delegating do not.

## Deliverables

1. **Report contracts** in `packages/core/src/subagent.ts`: add `WorkerReport`, `WriterReport`, `CriticReport`, `JudgeReport` and validators, bounded like the existing ones, with no field in which a global "verified" could be said. Every report may carry `thinkingRaised?: { from, to, reason }[]`.
   - The writer report lists the claim ids it used, and declares that it introduced no new claims; anything it could not ground is listed.
   - The critic judges method per check dimension and revision, like the verifier.
   - The judge report maps the panel: per item, the agreements, the disagreements with which reviewers said what, possible correlated error, and limitations. It has **no verdict field**.
2. **Runtime adapter** (`src/delegation/`): an interface of our own, for example `SubagentRuntime { launch, wait, reply, status }`, carrying the posture, the brief, the model, the thinking level, `fresh` context and background or not. Implement it over pi-subagents' programmatic API (event-bus RPC or structured delegation; choose from its docs and say why). If pi-subagents is not loaded, every delegation tool returns a clear blocked result naming the install command. Swapping to our own runtime later must touch only this module.
3. **Orchestrator tools**, always visible (not behind `capability_search`), each with a short exact description:
   - `delegate`: one posture (`scout`, `worker`, `writer`, `verifier` or `critic`), a self-contained brief, `thinking` (`low`, `medium` or `high`, capped by the configured ceiling), `background` (yes or no) and an optional model. Returns the validated report, or a run id when in background.
   - `delegate_wait`: returns the report, or the child's pending question with its request id.
   - `delegate_reply`: answers a child's question.
   - `review_panel`: posture `verifier` or `critic`, the brief, the subject's revision refs and 2 to 4 models. Launches the reviewers in parallel with fresh context and the brief only (**no author rationale, no parent transcript**). Validates each report and writes it to a file (handoff by file), then launches `judge` with the reports. Returns at most about 1.5k tokens: the judge's map plus the file paths. Exposure is recorded as `blind`.
   - `code_delegate`: runs gentle-pi as a separate `pi` process, `-e <gentle-pi path>`, in a code-subject git repository. The repository must be a git work tree and must not be the research directory or contain it. The gentle-pi path comes from configuration (for example env `GS_GENTLE_PI` or a settings key; document which), and is never loaded in-process. Apply a timeout. Returns the exit code, the handoff file path and the changed paths. Reuse the spike's spawn flags where they fit.
   - `ledger_record_checks`: writes `CheckRecord`s (for example from a panel) through the ledger's existing transaction API, with one person-confirmation dialog for the whole batch. Without a UI it refuses, like the existing write tools.
4. **Child-side `raise_thinking`**, an extension loaded into the children of `worker`, `writer`, `verifier` and `critic` (not `scout` or `judge`). It only raises, never above the ceiling, and requires a reason. Our tool records the change: it appends to an audit file that the adapter collects into the report's `thinkingRaised`. **Do not trust pi-subagents' result metadata**, which reports the launch level. The ceiling default and how it is configured are your choice; document them.
5. **Agents** in `packages/harness/agents/`, in pi-subagents 0.82.1 frontmatter, loaded through the existing `pi.subagents.agents` manifest key:
   - update `scout` and `verifier` as needed, and add `worker`, `writer`, `critic` and `judge`;
   - give each one charter sentence, least-privilege tools, a default thinking level and the report contract it returns;
   - `judge` is read-only and only compares; `writer` writes only through `packages/writing`'s tools;
   - none has the `subagent` tool, so children do not delegate.
6. **Orchestrator system prompt**, appended by our extension, through Pi's system-prompt hook (`before_agent_start` or the documented equivalent), only when the package is loaded. Short. It states:
   - delegation is by task kind: a table of the posture charters;
   - what the orchestrator does itself: conversation, planning, synthesis, direct ledger queries, and tasks no posture covers;
   - panels are on demand, for claims that matter and for final writing;
   - how to pick a thinking level per task;
   - the brief contract (ARCHITECTURE.md §9.3);
   - never pass the author's rationale to a panel;
   - record-changing actions need the person.

   Tests assert these invariants on the text.
7. **Prompts:**
   - `/draft`: the writing flow. `writer` drafts from the ledger, a `review_panel` checks fidelity, then the judge, then the person.
   - `/audit-claim`: a `verifier` panel on one claim revision, then the judge, then `ledger_record_checks` with confirmation.
   - Update `/lit-review` to delegate instead of doing domain work in the orchestrator.
8. **Docs:** update `packages/harness/README.md` and `packages/harness/docs/{agents,prompts}.md`. Cover what exists, how to install pi-subagents, the configuration (ceiling, gentle-pi path), and what has **not** been run live yet.

## Checks before handing back

- `packages/core` and `packages/harness` tests and typecheck pass. pnpm may time out: use `tsc --build` and `node --test` directly. The host has no workspace link for `discovery`, so harness tests may need the dev container (`docker/devcontainer.sh`; see `docker/README.md`). If you use the container, never run `npm install` in `/work` (it rewrites the root manifest; see the spike's incident).
- `biome check .` at the repo root: no new warnings over the baseline of 4 warnings and 2 infos.
- Fill `## Observed` with what was built, the tests, the choice of pi-subagents API and why, and what remains unverified.

## Observed

Implemented the numbered deliverables 1–8 as a candidate, with verification still **partial**:

- Added bounded WorkerReport/WriterReport/CriticReport/JudgeReport contracts and validators in core. All report types accept optional audited thinkingRaised. Writer declares no new claims and reports used ids/ungrounded requests; critic is method-scoped; judge maps differences without a verdict.
- Added always-visible delegate, delegate_wait, delegate_reply, review_panel, code_delegate and ledger_record_checks. Panels launch fresh reviewers in parallel, validate revision coverage/blind separation, save their reports, then launch judge by file. Child questions retain exact ids; panels resume through delegate_wait(panelId) without relaunching reviewers. Completion output is capped at 6000 bytes with a full judge file when necessary.
- Added worker/writer/critic/judge agent definitions; updated scout/verifier with explicit fresh context, thinking defaults and provider extensions. No child has delegation tools. Writer writes through writing_build only. Added the short orchestrator system-prompt hook, /draft and /audit-claim; /lit-review delegates domain work. Updated package/docs configuration and live-evidence limitations.
- Added child-only raise_thinking for worker/writer/verifier/critic. Ceiling: GS_MAX_THINKING, default medium; low/medium/high only. Our JSONL audit, not the peer's launch metadata or child assertions, populates thinkingRaised. GS_GENTLE_PI supplies the absolute gentle-pi path; code delegation spawns separate pi with the spike's offline/no-session/no-ambient-extensions flags, git-root containment checks and a 180000 ms default timeout (per-call 1–600000).
- P11: pi-subagents 0.82.1 is an optional pinned peer, separately installed with pi install npm:pi-subagents@0.82.1. No vendoring, patching, gentle dependency, dependency install by this worker or lockfile edit. The orchestrator reported installing existing workspace dependencies offline while this task was running.

### API choice and source

Read pi-subagents 0.82.1's docs/extension-api.md, docs/agents.md, docs/tool-reference.md and docs/configuration.md from the existing gs-work container volume, plus the task's working run.mjs/observe.ts. The adapter uses process-local v1 event-bus RPC for ping/spawn/status: it crosses separately installed Pi-package boundaries without assuming Node dependency resolution and preserves native async run ownership. Structured delegation is foreground-only, so was not selected. RPC has no wait/supervisor reply methods: Pi's documented prepareLoadout registered-tool seam retains the peer-owned wait/supervisor executables while hiding their declarations; only the adapter calls/parses them. Confirmed from the pinned package that pending DTO rows omit message text and replies use replyTo, not requestId; tests mirror those shapes. Peer prompt/skill resources must be filtered as shown in the README; native notices are reduced to our wait instruction before model context.

### Test-first and verification evidence

Core/delegation tests were authored before their implementation. Detailed initial RED output is not retained in the compacted context, so no complete initial RED record is claimed. The final missing-peer behavior test was observed RED: wait/reply returned `unknown owned run id` rather than the required installation command. After an availability check was added ahead of all four native delegation tools, the focused 36-test run was GREEN. Earlier intermediate tests exposed pinned supervisor DTO and stale-dist issues. Documentation is passive; checked structurally rather than claiming model-behavior proof.

Commands on the host after the orchestrator supplied workspace dependencies:

- node_modules/.bin/tsc --build: PASS (root project references).
- node --test packages/core/dist/subagent.test.js packages/harness/extensions/delegation.test.mjs packages/harness/extensions/code-checks.test.mjs packages/harness/extensions/resources.test.mjs: PASS, 36 tests.
- node --test packages/core/dist/*.test.js packages/harness/dist/*.test.js packages/harness/extensions/*.test.mjs: an earlier run passed all 363 then-present tests; final run passed 365/366 and failed the unchanged existing test `bounds an uncooperative mocked model with a service deadline` at packages/harness/dist/evidence.test.js:248 (`false !== true`). No unrelated timeout/test edits or unmodified rerun to hide the failure.
- node_modules/.bin/biome check .: final result has baseline 4 warnings and 2 infos, plus ONE remaining formatter error in packages/harness/src/delegation/pi-subagents.ts:27–30. Biome wants the setTimeout callback and timeout argument split across multiple lines. Stopped after the bounded correction attempts rather than claiming a clean check.
- git diff --check: PASS. No tool cache/scratch path is in git status. The task document was already untracked on entry and remains so; no commit or staging.

Existing core report cases and the existing write-tool suite passed, preserving old behavior. No existing CLI command/parser was changed, so a command-level old/new differential check was inapplicable.

### Unverified and handoff risks

No live model calls, real credentials or gentle-pi execution were used. Actual Pi/peer loading and declaration hiding, detached child provider/audit behavior, model-family separation, native questions, integrated writing prompts, interactive dialogs, code process-group timeout and gentle review receipts remain owner-run acceptance checks. Fake tests prove contracts, not OS confinement or scientific correctness. Run/panel ownership is session-memory-only and does not survive reload; report files need operator retention/cleanup. Concurrent mutation-capable children remain prohibited by policy, not an OS lock.

Three empty temporary directories from the initial missing-peer RED test remain outside the worktree and are named for parent cleanup (worker performs no deletion operations): /tmp/gpsSzhVa/gaKqimgI/gs-delegation-PzV0D6, /tmp/gpsSzhVa/gaKqimgI/gs-delegation-VQ4n1S, /tmp/gpsSzhVa/gaKqimgI/gs-delegation-rXyYK1. The corrected missing-peer path checks availability before creating service artifacts.
