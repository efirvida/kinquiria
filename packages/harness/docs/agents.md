# Research delegation

Load the harness after the pinned peer `pi-subagents@0.82.1`. Pi core does not run
children itself; `pi.subagents.agents` exposes these package definitions to that
peer. Definitions are never vendored from the peer. See [installation](../README.md#delegation-installation-and-configuration).

## Choose by task kind

| Posture | Charter | Default thinking | Authority |
| --- | --- | --- | --- |
| scout | Bounded exploration; returns `path:line` pointers | low | Read-only |
| reader | Data out of papers and files, each value with its quotation and place | low | Read-only; no shell |
| analyst | Bounded calculations and scripts on a declared surface | low | Only brief-authorized finite shell commands; no record changes |
| writer | Ledger-grounded synthesis, no new claims | medium | Writes only through `writing_build` from packages/writing |
| verifier | Evidence checks per dimension/revision | medium | Read-only |
| critic | Methodological assessment per dimension/revision | medium | Read-only |
| judge | Compares reviewer reports, never decides truth | medium | Reads the supplied report files only |

No child has delegation tools. Fresh context is explicit on every launch;
project/global instructions and skill inheritance are disabled. These are tool
allowlists and prompt constraints, **not an operating-system sandbox**. The analyst's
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

Core validators bound reports to 8000 UTF-8 bytes. Reader and analyst use the base id-only
report. Writer adds `usedClaimIds`, `introducedNoNewClaims: true` and `ungrounded`;
unsupported requested content is reported, not fabricated. Verifier judges each
subject revision/dimension; critic uses the same shape restricted to
`methodological-assessment`. Judge maps items into `agreements`, attributed
`disagreements`, `possibleCorrelatedError` and `limitations`; it has no verdict.
`ok` means task completion, never scientific validity.

Reader/analyst/writer/verifier/critic load the child-only `raise_thinking` extension.
It only raises within `GS_MAX_THINKING` (default medium) and needs a reason. The
adapter collects `thinkingRaised` from our JSONL audit file, discarding child
assertions and the peer's launch-level metadata. Scout and judge cannot raise.

## Models

In the application the person chooses the models: each posture runs with the row of
its kind of work in Settings (ADR-0078), read when the work is handed over. The host
gives the choices through `globalThis[Symbol.for("kinquiria.delegated-work")]`
(`src/delegation/routes.ts`). `delegate` and `review_panel` then have no model
parameter. A row without a model uses the session's; a chosen model out of reach
blocks the work with a reason, and none takes its place. In plain Pi, without that
port, the caller names the models.

## Panels and child questions

`review_panel` takes verifier/critic, a brief, pinned subject refs and 2–5 model
ids. Reviewers launch in parallel with fresh context and the same brief only.
Never pass author rationale, previous reviews, or the parent transcript. Their
reports must declare blind exposure and contain the requested subject revisions.
Invalid reviewers remain explicit failures; they do not discard valid siblings.
Judge reads only valid reports if at least two survive; otherwise the panel fails
without launching judge. A mixed panel returns `status: "failed"` with `failures`,
the valid files and the judge map. Returned reviewer ids map valid file order to
models (not the original positions of failed reviewers).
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
v1 event-bus RPC for ping/spawn/status/resume/stop. RPC is async-only, so foreground requests
are launched in background then waited. Structured delegation was not chosen
because it is foreground-only. The peer has no supervisor/wait RPC methods:
Pi's public `prepareLoadout` seam retains those package-owned executable tools
while hiding native declarations, and the adapter calls them internally. The
0.82.1 pending DTO omits message text; only the adapter parses its pending text.
Runtime notifications are reduced to our small wait instruction before model
context. Filter the peer's skill/prompt resources as documented in the README.

### Conformance, repair and duplicate launches

Every launch sends its exact core posture JSON Schema as `outputSchema`, including
reviewers and judge. All report objects reject unknown fields; required fields,
enums, non-empty strings and per-field bounds match the core contracts. The
validator additionally checks serialized UTF-8 bytes, writer claim inclusion and
strictly increasing thinking changes. Each agent file includes one valid JSON
example and lists its required fields. Optional `nextStep` must not be blank.

On a structurally invalid report the service retains the raw file and sends the
validation problems once via RPC `resume` to that exact retained child. In 0.82.1
this opens the stored session context under a new runtime id; it is **not** a fresh
spawn and retains the model/tools/budgets. The service keeps the original public
owned id for waits and replies. Missing recovery/session eligibility, a rejected
resume or an invalid repaired report fails closed, without a spawn fallback.
Terminal validation failures carry `problems` and `reportPath`; repeated waits do
not spend another repair round. Panel-specific blind/revision eligibility failures
are reported rather than treating an exposed review as blind.

The orchestrator must report failed delegations to the person, never relaunch the
same task. The session service reserves a posture + SHA-256 brief identity before
launch, including when the launch receipt is lost. An identical launch is refused
unless `personApprovedOverride: true` explicitly attests the person's approval.
The flag is available on `delegate` and `review_panel`; it is not automatic retry
authority. Independent panel reviewer labels distinguish the sibling briefs.

### Reported-token cap

`GS_CHILD_TOKEN_CAP` is a positive safe integer, default **40000** reported tokens
per child, including judge. Embedders may set `DelegationService`'s `tokenCap`
option. Repair shares the original delegation allowance instead of resetting it.
The adapter samples targeted status `details.totalTokens` every second while a
run is owned, including background runs, and checks before/after waits. At or
above the cap it calls RPC `stop` and returns a failed result naming the cap; no
report is accepted after that boundary. Session shutdown disposes the monitors.

This caps **reported** usage, not tokens reserved before a provider request. One
response or delayed usage update can overshoot before cancellation. A stop receipt
is not process-terminal proof. If usage/status is unavailable, the explicit native
`timeoutMs: 180000` is the backstop, not a claim that unreported tokens were
counted. No live provider accounting or cancellation has been verified here.

The peer is installed separately, not imported through another package's private
node_modules. If absent, runtime requests return a blocked result naming
`pi install npm:pi-subagents@0.82.1`. Local tests use fakes, including the documented
RPC and pending/reply shapes. No production harness model call, live model
separation, live audit collection or gentle review receipt was observed in this
unit. The earlier ADR-0012 spike is evidence about the spike, not this integration.
