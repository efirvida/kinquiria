# Research delegation

Load the harness after the pinned peer `pi-subagents@0.82.1`. Pi core does not run
children itself; `pi.subagents.agents` exposes these package definitions to that
peer. Definitions are never vendored from the peer. See [installation](../README.md#delegation-installation-and-configuration).

## Choose by task kind

| Posture | Charter | Default thinking | Authority |
| --- | --- | --- | --- |
| scout | Bounded exploration; returns `path:line` pointers | low | Read-only |
| worker | Bounded extraction/computation on a declared surface | low | Only brief-authorized finite shell commands; no record changes |
| writer | Ledger-grounded synthesis, no new claims | medium | Writes only through `writing_build` from packages/writing |
| verifier | Evidence checks per dimension/revision | medium | Read-only |
| critic | Methodological assessment per dimension/revision | medium | Read-only |
| judge | Compares reviewer reports, never decides truth | medium | Reads the supplied report files only |

No child has delegation tools. Fresh context is explicit on every launch;
project/global instructions and skill inheritance are disabled. These are tool
allowlists and prompt constraints, **not an operating-system sandbox**. A worker's
shell must run only commands explicitly granted in its brief.

The orchestrator keeps conversation, planning, synthesis, direct ledger queries,
and tasks outside these charters. It delegates posture tasks by kind, not by a
"small enough to do myself" estimate. One mutation-capable child at a time per
research workspace is an orchestration rule, not a cross-process lock.

## Brief and reports

Every self-contained brief names `research_id`, full question text and ids, exact
allowed edit paths/entity types (never `.`), output contract, integrity policy,
input paths and `content_hash` values, resource/network permissions and review
profile. No whole ledger dump, parent transcript, or unprovenanced claims.

Core validators bound reports to 8000 UTF-8 bytes. Worker uses the base id-only
report. Writer adds `usedClaimIds`, `introducedNoNewClaims: true` and `ungrounded`;
unsupported requested content is reported, not fabricated. Verifier judges each
subject revision/dimension; critic uses the same shape restricted to
`methodological-assessment`. Judge maps items into `agreements`, attributed
`disagreements`, `possibleCorrelatedError` and `limitations`; it has no verdict.
`ok` means task completion, never scientific validity.

Worker/writer/verifier/critic load the child-only `raise_thinking` extension.
It only raises within `GS_MAX_THINKING` (default medium) and needs a reason. The
adapter collects `thinkingRaised` from our JSONL audit file, discarding child
assertions and the peer's launch-level metadata. Scout and judge cannot raise.

## Panels and child questions

`review_panel` takes verifier/critic, a brief, pinned subject refs and 2–4 model
ids. Reviewers launch in parallel with fresh context and the same brief only.
Never pass author rationale, previous reviews, or the parent transcript. Their
reports must declare blind exposure and contain the requested subject revisions.
Reports are saved privately, then judge reads those files; the return includes
its bounded comparison and file paths. Reviewer identities R1…RN correspond to
model order. Prefer different model families when available; separate contexts
and agreement do not guarantee independence.

If a child asks a question, `delegate_wait` returns its run id, request id and
question; answer with `delegate_reply`. A panel also returns `panelId`: after
replying to the child, call `delegate_wait` on that panel id to resume without
relaunching reviewers. Runs and panel continuations are owned in memory by the
current session; reload/resume recovery is not implemented here.

Each review remains a separate check. `ledger_record_checks` uses one confirmation
for a batch and commits through the ledger transaction API. No UI or a declined
confirmation means no record change. Model agreement is never a global scientific
`verified` badge.

## Runtime boundary and limits

Only `src/delegation/pi-subagents.ts` knows the native protocol. It uses in-process
v1 event-bus RPC for ping/spawn/status. RPC is async-only, so foreground requests
are launched in background then waited. Structured delegation was not chosen
because it is foreground-only. The peer has no supervisor/wait RPC methods:
Pi's public `prepareLoadout` seam retains those package-owned executable tools
while hiding native declarations, and the adapter calls them internally. The
0.82.1 pending DTO omits message text; only the adapter parses its pending text.
Runtime notifications are reduced to our small wait instruction before model
context. Filter the peer's skill/prompt resources as documented in the README.

The peer is installed separately, not imported through another package's private
node_modules. If absent, runtime requests return a blocked result naming
`pi install npm:pi-subagents@0.82.1`. Local tests use fakes, including the documented
RPC and pending/reply shapes. No production harness model call, live model
separation, live audit collection or gentle review receipt was observed in this
unit. The earlier ADR-0012 spike is evidence about the spike, not this integration.
