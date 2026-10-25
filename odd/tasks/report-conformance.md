# Children return reports that conform on the first try, and no fresh relaunch (2026-10-25)

The orchestrator end-to-end run ([`experiments/orchestrator-e2e/README.md`](../../experiments/orchestrator-e2e/README.md), [task](orchestrator-e2e.md)) failed E2 and E3 for one root cause: each child was told only to return "an object" (`outputSchema: {type:"object"}`). Its report failed the strict posture validators: missing separation or required fields, unknown fields, an empty `nextStep`. The orchestrator then relaunched from scratch, five times in E2, and the run passed its token budget.

Objective: make conformance structural and make retries bounded and cheap. Use no models and make no live calls; tests use fakes.

## Allowed edit surfaces

packages/core/src/subagent.ts
packages/core/src/subagent.test.ts
packages/harness/**
odd/tasks/report-conformance.md

## Deliverables (each test first)

1. **An exact JSON Schema per posture report, derived from the core contracts.**
   - Export from `packages/core/src/subagent.ts` one JSON Schema for each of the scout, worker, writer, verifier, critic and judge reports.
   - Each schema has `additionalProperties: false`, the required fields, the enums (dimensions, outcomes, exposure), and string and array bounds that match `SUBAGENT_REPORT_LIMITS`. Optional strings that must not be empty get `minLength: 1`.
   - Keep the schemas and the validators from drifting with a test: for each posture, a set of sample reports, valid and invalid, on which the schema and the validator must agree. The validator stays authoritative for the rules a schema cannot express. Name those rules in the test.
   - Write the schema checking in the test by hand; there is no network install, so do not add a JSON Schema library unless one is already in the lockfile.
2. **The adapter sends the posture's exact schema** as pi-subagents' `outputSchema` (replacing `{type:"object"}`) for every launch, including panel reviewers and the judge.
3. **The agent files state the exact report shape.** Each `packages/harness/agents/*.md` shows its report as one complete minimal valid example, together with its required fields, in agreement with the schema. A test checks that each agent's example passes its validator.
4. **One repair round, then fail closed. Never a fresh relaunch.**
   - When a report fails validation, the service sends the validation problems back **to the same child run** once, through pi-subagents' continuation or reply mechanism (read its 0.82.1 docs in the dev-container volume at `/work/experiments/agent-runtime-spike/runtime/node_modules/pi-subagents/docs`; read only, with `sg docker -c 'docker run --rm --network none -v gs-work:/work --entrypoint cat gentle-science-dev <file>'`).
   - If the repaired report is still invalid, `delegate` and `review_panel` return a failed result carrying the problems and the path of the raw report file.
   - If pi-subagents offers no way to continue the same run, return the failure without repair and say so in `## Observed`.
   - In a panel, one invalid reviewer does not discard the others. The judge runs on the valid reports and the failure is reported, unless fewer than two are valid; then return a failure without running the judge.
5. **The orchestrator never relaunches an equivalent task.**
   - The orchestrator prompt says: on a failed delegation, report it to the person; never relaunch the same task.
   - The service refuses a second identical launch (same posture and brief hash) within a session with a clear error, unless the request carries an explicit person-approved override flag.
6. **A hard token cap per delegation**, configurable (document the key; default 40k reported tokens per child, judge included). Enforce it from the runtime's usage reporting if pi-subagents exposes per-run usage; cancel the run and return a failed result naming the cap. If per-run usage is not available, say so in `## Observed`, and use pi-subagents' own limits (turns or timeout) as a proxy.

## Checks before handing back

- Run the core and harness tests and the typecheck (`tsc --build` and `node --test` directly).
- Run `biome check .` at the repo root (baseline 4 warnings and 2 infos).
- Fill `## Observed` with what was built, the tests (RED and GREEN), which pi-subagents mechanisms were used and what remains unverified live.

## Observed

Implemented deliverables 1–6 in the allowed core/harness surfaces. No model calls,
credential use, installation or commits. The pre-existing untracked task document
was preserved and this observation section appended.

### Contracts and agent instructions

Core exports `SCOUT_REPORT_SCHEMA`, `WORKER_REPORT_SCHEMA`,
`WRITER_REPORT_SCHEMA`, `VERIFIER_REPORT_SCHEMA`, `CRITIC_REPORT_SCHEMA`,
`JUDGE_REPORT_SCHEMA` and the posture-keyed `SUBAGENT_REPORT_SCHEMAS` map. Objects
reject additional properties, including nested report objects; required fields,
conditional failure reason, enums, id arrays, note lengths and posture bounds
come from the contracts. Optional text is non-empty when present. The validators
remain authoritative for the serialized 8000-byte UTF-8 limit, writer claim-id
inclusion and increasing thinking levels. The hand-written test interpreter and
recursive structural mutations exercise each posture's required fields, nested
unknown keys, enum errors, blank strings and array/string overflow. No schema
library was installed.

Every native spawn now receives its posture schema, including reviewers and
judge. All six agent files list required fields and contain exactly one complete
valid fenced JSON example; examples are validated in the harness test.

### Native protocol and bounded recovery

Read the installed volume's `docs/extension-api.md`, `tool-reference.md`,
`configuration.md` and `observability.md` read-only through the prescribed
network-disabled Docker invocation. An initial attempt to read `docs/README.md`
failed because that file does not exist; the docs directory was listed to locate
the actual files.

The documented RPC `resume` is used for one repair attempt against the exact
retained child id, following targeted status inspection. In 0.82.1 it starts a
new runtime child **from the stored session context**, not a fresh-context spawn;
its ownership, persisted-session, contract and lease checks remain native-owned.
Validation problems are the continuation message, and repair output has its own
path so the original raw report is retained. Public waits/replies keep the owned
logical id while routing to the continuation's runtime id. Missing/rejected
resume has no fallback spawn. Invalid final reports return `failed`, `problems`
and `reportPath`; failed validation results and panel terminals are cached and
concurrent child waits share one promise, preventing repeated repair rounds.

Panels retain valid siblings. With at least two valid reports judge compares
only those files, with returned reviewer-to-model attribution in valid file
order; the overall result still reports reviewer failures. With fewer than two,
no judge launches. A failed judge also retains valid reviewer files and earlier
reviewer failures. Blind-exposure/revision eligibility failures are reported
rather than treating exposed or wrong-revision reviews as valid.

The orchestrator prompt prohibits equivalent relaunch and requires reporting a
failed delegation to the person. The service reserves posture + SHA-256 brief
identity before awaiting launch (so lost receipts cannot trigger redispatch).
`personApprovedOverride: true` on delegate/panel is the explicit person-approved
exception. Independent reviewer labels distinguish intentional sibling briefs.

### Token cap

`GS_CHILD_TOKEN_CAP` defaults to 40000 reported tokens per child, judge included;
it must be a positive safe integer. Embedders can use the service `tokenCap`
option. Targeted status `details.totalTokens` is sampled every second, including
background runs, and before/after waits. At the cap the adapter sends RPC `stop`
and returns a named failed result, never accepting the report. Repair carries
forward spent usage rather than receiving a fresh allowance. A refused stop
still yields a cap failure, explicitly marked `stop unconfirmed`. Monitors are
disposed on session lifecycle reset. The native 180000ms timeout remains the
backstop if usage/status reporting is unavailable.

This is a reported-usage boundary, not a pre-request token reservation. A single
response or delayed status update can overshoot. Cancellation acknowledgement
is not proof of process termination.

### Test-first evidence and verification

- RED: the new core schema agreement test failed on missing Worker schema.
- RED: conformance tests failed on invalid agent examples, `{type:"object"}`
  dispatch, thrown invalid reports, absent repair/duplicate guard and panel
  failure handling (7 failures in the initial combined harness/core run).
- Additional RED cases captured nested schema/validator drift, panel-specific
  invalid exposure, continuation-question ownership, refused native stop and
  failure evidence lost when judge fails. Each was corrected and rerun GREEN.
- GREEN: focused command
  `node_modules/.bin/tsc --build && node --test packages/core/dist/subagent.test.js packages/harness/extensions/conformance.test.mjs packages/harness/extensions/delegation.test.mjs`
  passed all 38 tests. Fakes also prove background cancellation without a wait,
  shared initial/repair allowance, no fallback spawn, success after repair,
  failed repair, unsupported repair, approved override, reviewer survival and
  the no-judge threshold. Existing question/reply, thinking audit and blind
  panel behaviors remain covered.
- `node_modules/.bin/tsc --build`: exit 0.
- `node --test packages/core/dist/*.test.js`: 138 passed, 0 failed.
- `node --test packages/harness/dist/*.test.js packages/harness/extensions/*.test.mjs`:
  244 passed, 0 failed.
- `node_modules/.bin/biome check .`: exit 0; baseline 4 warnings and 2 infos,
  no new diagnostics. Initial formatting errors were corrected only in the
  allowed files, without applying unrelated baseline fixes.
- `git diff --check`: clean. Tests create fresh OS-temp fixtures and remove
  them in teardown. No repository scratch/cache was introduced. No historical
  CLI differential was run: these are library/tool contracts verified with
  fakes, and no separate base-copy command was authorized.

### Not verified live

No production child/model was launched. First-attempt model conformance,
provider-specific JSON Schema support, retained-session resume eligibility and
actual model/tool/schema inheritance, live cumulative accounting across a
resume, real usage freshness, native cancellation/process termination, and
end-to-end E2/E3 token savings remain unverified. State is session-memory owned;
reload/resume recovery remains outside this unit. The native resume may reject
an ineligible child, which intentionally fails closed rather than starting over.

