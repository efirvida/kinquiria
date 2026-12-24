# Research delegation

The application runs the work the agent hands over: each piece of work is a session of
its own, opened in the application's process with the models and keys it holds in
memory. Pi alone gives an extension no way to do that, so there `delegate` and
`review_panel` answer that the work must be done in the session.

## Choose by task kind

| Posture | Charter | Default thinking | Authority |
| --- | --- | --- | --- |
| scout | Bounded exploration; returns `path:line` pointers | low | Read-only |
| reader | Data out of papers and files, each value with its quotation and place | low | Read-only; no shell |
| analyst | Calculations, scripts and notebook cells in the project's environment | low | Notebook and script tools only; the person allows each change and each run |
| writer | Ledger-grounded synthesis, no new claims | medium | Writes only through `writing_build` from packages/writing |
| reviewer | Evidence, methods and calculations, per dimension and revision, with lenses | medium | Read-only |
| judge | Compares the reviewers' reports, never decides truth | medium | No tools; the reports are in its brief |

No child has delegation tools. Each starts with the instructions, tools and extensions
of its file in `agents/`, and nothing else: no project or global context files, no
skills, no part of the conversation. A tool outside the list does not exist for it, and
a path outside the project is refused. A tool that asks the person asks through the
dialogs of the conversation. These are tool lists, **not an operating-system sandbox**.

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
unsupported requested content is reported, not fabricated. Reviewer judges each
subject revision and dimension; a lens names the dimension it fills. Judge maps items into `agreements`, attributed
`disagreements`, `possibleCorrelatedError` and `limitations`; it has no verdict.
`ok` means task completion, never scientific validity.

Reader, analyst, writer and reviewer may use `raise_thinking`.
It only raises within `GS_MAX_THINKING` (default medium) and needs a reason. The
session that runs the work records each raise and writes `thinkingRaised`; what the
child says about it is discarded. Scout and judge cannot raise.

## Models

In the application the person chooses the models: each posture runs with the row of
its kind of work in Settings (ADR-0078), read when the work is handed over. The host
gives the choices through `globalThis[Symbol.for("kinquiria.delegated-work")]`
(`src/delegation/routes.ts`). `delegate` and `review_panel` have no model
parameter. A row without a model uses the session's; a chosen model out of reach
blocks the work with a reason, and none takes its place. `thinking` is the
level used when the row sets none.

## Panels and child questions

`review_panel` takes a brief, pinned subject refs and lenses. The reviewers are the ones
of Settings (two to five); with one model or none chosen, two run on the same model.
They start in parallel, with the same brief only.
Never pass author rationale, previous reviews, or the parent transcript. Their
reports must declare blind exposure and contain the requested subject revisions.
Invalid reviewers remain explicit failures; they do not discard valid siblings.
The judge gets the valid reports in its brief, if at least two survive; otherwise the
panel fails without a judge. A mixed panel returns `status: "failed"` with `failures`,
the valid files and the judge map. Returned reviewer ids map valid file order to
models (not the original positions of failed reviewers).
Reports are saved privately; the return includes the comparison and the file paths.
Prefer different model families when available; separate contexts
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

`src/delegation/helper-runtime.ts` is the runtime of the application. Work with tools
runs in `sessions.ts`: a session of its own, opened by the driver
(`packages/driver/src/helpers.ts`) through the `HelperHost` contract that both packages
state. Work without tools, such as the judge or a review of ADR-0079, runs in
`nested.ts` as calls to the model. Both share five turns at a time, a limit of 15
minutes of work each (waiting for the person does not count) and the words for a failure.

Nothing is written to disk but the reports. A key stays in the application's memory: it
is in no file, environment variable or prompt. The end of the work never starts a turn
of the conversation. Stopping the agent, or closing its session, stops all its work.

### Conformance, repair and duplicate launches

Every launch sends its exact core posture JSON Schema as `outputSchema`, including
reviewers and judge. All report objects reject unknown fields; required fields,
enums, non-empty strings and per-field bounds match the core contracts. The
validator additionally checks serialized UTF-8 bytes, writer claim inclusion and
strictly increasing thinking changes. Each agent file includes one valid JSON
example and lists its required fields. Optional `nextStep` must not be blank.

On a structurally invalid report the service keeps the raw file and sends the validation
problems once to the same session, which keeps its context, model, tools and budget. An
invalid second report fails closed; no new session replaces it.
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
option. The repair shares the allowance of the task. The count is taken after each
answer of the model, without the tokens read from the provider's cache; at or above
the cap the session stops and no report is accepted. One answer can go past it before
it is counted.

Tests run the real sessions against a local stand-in for a model server. No real model
has been used with this runtime yet.
