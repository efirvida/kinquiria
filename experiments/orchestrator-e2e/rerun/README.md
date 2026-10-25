# Conformance rerun: E2 and E6 recording pass; E3 and E4 fail

**One attempt each, 93,320 reported tokens total. The watchdog did not trip.** No product code changed, no dependencies were installed, and no credentials were opened. E1, E5 and E6's already-passing refusal were not repeated. This is bounded live evidence, not full orchestrator acceptance.

## Results

| Case | Result | Parent tokens | Child tokens | Total | Evidence |
| --- | --- | ---: | ---: | ---: | --- |
| E2 scout | **PASS** | 8,446 | 13,908 | **22,354** | One scout launch, zero service repairs, valid first-launch report citing `paper.md:2`: ten adults, no children. Parent performed zero reads. Scout used grep and one read. An incidental parent wait after completion was rejected; see below. |
| E3 blind panel | **FAIL** | 8,833 | 46,724 | **55,557** | Both verifier reports validated and were written to files, with `exposure: blind`, `contextSeparated: true`, and the pinned claim revision. All seven verifier requests excluded the parent marker. Judge launch failed model resolution before any judge request: no judge report or verdict-free map was obtained. |
| E4 thinking raise | **FAIL** | 5,545 | 9,864 | **15,409** | One low worker launch. It called `raise_thinking` before reading, but received `child thinking audit is not configured`. No audit file or collected `thinkingRaised`; all worker requests stayed low. WorkerReport itself validated. |
| E6 recording | **PASS** | 0 | 0 additional | **0 additional** | Offline continuation recorded the two actual, valid E3 verifier judgements through the fixture's ledger API. Both `queryLedger("findings", …)` (the `ledger_findings` implementation) and `FileLedger.findings()` returned the same two open semantic-support findings for C-1's unchanged revision, `CHK-1-1` and `CHK-2-1`, omitted 0. |
| **Total** | | **22,824** | **70,496** | **93,320** | Four actual child runs; no judge model call. |

`events.jsonl` records the runner's initial E6 `NOT_RUN` because its completed-panel gate was not reached. `recording.jsonl` supersedes that provisional result: both valid reviewer files already existed despite judge failure, so E6's first and only recording attempt used them, not fabricated substitutes. No model case was restarted.

## Defects retained, not fixed

1. **E3 — omitted judge model becomes invalid `inherit:medium`.** `DelegationService.waitPanel` launches the judge without a model; `PiSubagentsRuntime.launch` serializes that as `inherit:medium`. Native pi-subagents 0.82.1 rejected it with `Unknown subagent model 'inherit:medium' in the active Pi model registry.` See `events.jsonl`, E3's `rpc_failure`. Proposed fix: resolve an omitted model to the active parent's concrete provider/model through the runtime boundary, or use the native supported inheritance representation; pin a native integration regression for a panel with no explicit judge model. Do not weaken report validators.
2. **E4 — config-line parsing still does not match the native task envelope.** The wrapped task contains exactly one config occurrence, but on `Task: GS_CHILD_CONFIG …`, not a standalone line. `extensions/raise-thinking.js` only accepts lines starting `GS_CHILD_CONFIG `, leaving config unset. The retained worker tool result confirms the error above; `accounting.jsonl` records the sanitized prefix and counts. Proposed fix: emit an unambiguous standalone owned config block across the native envelope, or recognize the exact native prefix safely while still rejecting ambiguous duplicates. Add a regression using the real `Task: ` envelope and verify both the audit bytes and collected report field.
3. **E2 incidental completion/wait mismatch.** After a successful foreground delegate result, the parent called `delegate_wait`, rejected with `unknown owned run id`. E2's requested acceptance conditions still passed. Inspect the completion notification/loadout bridge and owned-run id handling; preserve owned IDs or suppress already-settled wait instructions. The attempted wait's argument was not retained, so the precise bad-id source is unproven.

**Correction (final run, 2026-10-25):** this observation was a false positive. The observer matched the prompt's first line, which is empty, so `orchestrator:true` was true for every request whatever it contained. Fixed in `observe.mjs` (`ORCHESTRATOR_MARKER`). Earlier text: all children also had the orchestrator prompt marker in their system context (`orchestrator:true`). This did not expose the parent canary or delegation tools to the reviewers, but merits a separate posture-prompt/loadout audit; no claim of scientific independence follows from different model names.

## Accounting and safeguards

- Every assistant completion from all three parents and all four children appended `kind:"assistant"` with numeric `usage` to the existing `/tmp/gs-e2e-events.jsonl`. Nothing reset that file or stopped the watchdog.
- The old observer used `kind:"usage"` without `usage`, invisible to the prepared watchdog. This experiment-only instrumentation was corrected before calls. Two regression tests failed as intended, then all four observer tests passed.
- `accounting.jsonl` reconciles each case's observed child usage exactly against retained native completion metadata, without adding it twice. All **21 assistant usage events** are counted, including cache tokens. No code subprocess ran.
- Parent-owned watchdog log advanced from 0 to **93,320**. `/tmp/WATCHDOG_TRIPPED` remained absent. Runner and request stop: 110,000; untouched watchdog: 135,000; hard authorization: 150,000. Neither stop threshold was reached, so live stop enforcement itself is untested.
- Actual models: `nan/glm5.3-flash` and `nan/qwen3.6`; parent/scout/worker low, verifiers medium. `GS_CHILD_TOKEN_CAP=40000` supplied to each parent and inherited by children. Relaunch guard stayed enabled; no override, no resume, no second case attempt.
- Container versions: Node 22.23.4, Pi 1.4.0, pi-subagents 0.82.1, gentle-pi 4.3.0. Product checkout/build under test: `d435e01`. Only experiment files were resynchronized; no product rebuild or mutation was needed.

## Evidence and verification

- `events.jsonl`: sanitized runner output and allowlisted observer events; no raw provider streams, headers, bodies or model transcripts.
- `recording.jsonl`: the two retained E3 verifier reports, exact derived checks and both findings responses.
- `accounting.jsonl`: native/observer reconciliation, watchdog log, and bounded E4 error evidence.
- `record.mjs`: model-free, one-recording continuation; uses shared `../fixture.mjs` transaction and mapping helpers.
- `verify.mjs`: model-free accounting, model/thinking, canary and error-envelope assertions.

Executed inside the prepared container using `sg docker -c 'docker exec -u $(id -u):$(id -g) …'`:

| Inner command | Observed result |
| --- | --- |
| `node --test experiments/orchestrator-e2e/runner.test.mjs` | RED: two new failures, two existing passes. GREEN/final: 4/4 pass. Host-only first run could not resolve unbuilt harness/dist; tests were run against the prepared container build instead. |
| `node --check experiments/orchestrator-e2e/run.mjs` | Pass before execution. |
| `node experiments/orchestrator-e2e/run.mjs E2 E3 E4` | Exit 0; executed E2, E4, E3 in that order; case results above. No repeat. |
| `node experiments/orchestrator-e2e/rerun/record.mjs /tmp/gs-e2e-research-ct47X2 /tmp/gs-delegation-OiIZUG/e64aa5be-27d9-4b1f-82cf-4196b657a3dc.R1.json /tmp/gs-delegation-OiIZUG/de264c71-1c53-4e75-a470-3314746d0aaa.R2.json` | Exit 0; first and only E6 recording; assertions pass. |
| `node experiments/orchestrator-e2e/rerun/verify.mjs` | Exit 0; all reconciliation and retained-evidence assertions pass. |
| `ps -eo pid,comm` | Only tini, sleep, parent watchdog node, and inspection ps; no remaining Pi processes. |

Live experiment outcomes have no deterministic RED expectation; instrumentation changes used test-first development. No broad product suite ran because no product code changed. No further live run is authorized by this completed unit; remaining tokens do not authorize a retry.

Container fixtures/artifacts are retained for the owner: `/tmp/gs-e2e-research-ct47X2`, `/tmp/gs-delegation-*`, `/tmp/pi-subagent-session-*`, `/tmp/pi-subagents-uid-1000`, and the append-only watchdog stream/log. Prepared `/tmp/gs` and `/tmp/agent` remain parent-owned. The owner, not this runner, controls container teardown and watchdog lifetime.
