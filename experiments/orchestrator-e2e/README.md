# Orchestrator E2E: partial live evidence, not acceptance

> Historical first-run evidence. The bounded post-conformance rerun is documented in [`rerun/README.md`](rerun/README.md). The reused runner now accepts only E2/E3/E4; the original all-case command below is historical and must not be run under the rerun authorization.

**E1 and E5 passed; E2, E3 and E4 failed their intended flows. E6's refusal passed; its panel-to-ledger continuation was not run.** No complete blind panel/judge was obtained. Stop here: the experiment exceeded the ~300k-token authorization. There were **376,079 observed event tokens**, or **at least 386,561** after recovering retained child usage; earlier missing child usage and both gentle-pi subprocesses make the true total higher. No further model calls were made after detecting this.

## Outcomes and evidence

Tokens below are cumulative across attempts, not just the last run. Counts are lower bounds wherever noted. Selected events are in `attempt-1.jsonl` through `attempt-4.jsonl`; these are **not raw Pi/provider streams**. `accounting.json` reconciles retained native completion metadata with parent usage without double counting observed children.

| Case | Outcome | Accounted tokens | Observed evidence |
| --- | --- | ---: | --- |
| E1 Loading | PASS | 9,034 | Attempt 3: all eight requested orchestration/discovery tools appear in the provider tool list; native delegation declarations absent; orchestrator prompt present. Native discovery returns scout, worker, writer, verifier, critic and judge, all `source: package`, from `/tmp/gs/packages/harness/agents`. No matched native `Use subagent/bg_wait` instruction. |
| E2 Delegation | FAIL (eventual validated report) | ≥97,571 | Parent used `delegate`/scout and never `read`. Attempt 3 rejected fenced JSON. Attempt 4 used native structured output, but four reports failed posture validation before the fifth returned a valid report citing paper.md:2, ten adults. Repeated launches violate the bounded/no-retry experiment instructions; this is not a clean one-read success. Earlier unretained child usage is missing. |
| E3 Blind panel | FAIL | ≥221,827 | Attempt 3 rejected prose/fenced reports. Attempt 4 launched verifier children on glm5.3-flash and qwen3.6; their observed requests had no parent canary. Reports repeatedly failed strict validation (missing separation/required fields, unknown fields, empty nextStep). No completed panel, judge report or complete three-file handoff. Parent process reached its 240-second limit. Earlier unretained child usage is missing. |
| E4 Thinking audit | FAIL; post-fix live rerun NOT_RUN | ≥26,759 | Attempt 3 returned WorkerReport without `thinkingRaised`. Attempt 4's verifier inputs independently show `firstLineConfig:false, wrappedConfig:true`: native wrapping moves the configuration line. Deterministic regression/fix now covers that envelope, but no live rerun was allowed after the budget stop. |
| E5 Code subject | PASS after fix | ≥19,419 | Research workspace refused with the exact separation error. Attempt 1 wrote sum.mjs but failed collecting paths because HEAD was unborn. Attempt 3: `exitCode:0`, `timedOut:false`, handoff path and changed paths `.gs-handoff-….md`, `sum.mjs`; both files reported by git. Explicit subprocess model nan/glm5.3-flash and low were configured. Code subprocess usage was discarded by the existing process adapter and cannot be reconstructed from these captures. |
| E6 Ledger refusal | PASS | 11,951 | Two real non-interactive calls refused: `recording checks needs a person to confirm it; this session has no interactive user`. Existing deterministic tests prove refusal leaves the ledger unchanged. |
| E6 panel checks → findings | NOT_RUN | 0 additional | No completed panel existed. The script did not fabricate reviews or substitute unrelated checks. |

The fixture paper says: “Ten adults participated. No children participated.” The deliberately refuted claim is “Only children participated.” A source, claim and evidence link are seeded through `FileLedger.commitTransaction`, then reindexed; claim revisions are byte hashes. The synthetic link's asset id is a fixture placeholder, not an admitted PDF. No mechanical PDF locator check is claimed.

### Failures, fixes and remaining defects

| Finding | Change and verification |
| --- | --- |
| `code_delegate` implicitly selected subprocess model/thinking | RED: expected `--model` was absent. GREEN: explicit configurable `GS_CODE_MODEL` (default nan/glm5.3-flash) and `GS_CODE_THINKING` (default low), capped through the existing thinking helper. Invalid thinking rejects before spawning. Live E5 rerun passed. |
| An unborn code repository caused `git diff … HEAD` to throw after successful work | RED: public service test with missing HEAD rejected. GREEN: probe HEAD; preserve the old diff for existing HEAD, otherwise collect staged/unstaged paths without HEAD, plus existing untracked paths. Live E5 rerun passed. |
| File-only child output contained Markdown fences/prose | RED: native spawn lacked an output schema. GREEN: request native `outputSchema: {type:"object"}` and keep the existing strict posture validators. Live rerun proves structured_output executes and eventually yields a valid scout report. **This is insufficient for reliable posture conformance**: the schema does not describe the full report, and panel validation still fails. Do not relax validators to accept those failures. |
| `raise_thinking` assumed configuration was the first input line | RED: a wrapped native task threw “missing child thinking audit configuration”. GREEN: accept exactly one standalone configuration line anywhere in the task envelope; reject absent/duplicate lines. Preserve first-line behavior; test tool result, level and audit bytes. **Live audit collection remains unverified.** |
| Experiment retry/budget enforcement relied on prompts and throwing a hook error | The model retried failed launches; Pi reported hook errors without guaranteeing cancellation. The run overshot its budget before the foreground command returned. RED/GREEN deterministic observer tests now require `ctx.abort()` and `ctx.shutdown()` at the conservative 250k request threshold and block repeated delegate/panel calls with `terminate:true`. **No live validation of the corrected guard was performed**, and in-flight concurrent usage can still overshoot a threshold. |

Attempt 1–2's “Unknown agent … disabled by a settings override” was **experiment setup**, not a harness defect: CLI `-e` alone does not supply pi-subagents' settings-based package scan. Adding the harness to disposable `settings.packages` made its six manifest agents discoverable; no agent definitions were copied. README installation instructions already document that configuration. Attempt 1's false prompt observation was an observer bug (escaped multiline comparison); corrected instrumentation sees the orchestrator prompt in attempts 2–4.

## Reproduce only with renewed model-budget authorization

The parent owns credential-bearing container creation and teardown. This runner never opens, copies, lists or prints either auth file. It expects an already-prepared `gs-e2e` container:

- image `gentle-science-dev`, network `gs-net`, normal image entrypoint with host DEVC_UID/GID;
- read-only worktree at `/src-e2e`, writable offline-built copy at `/tmp/gs`;
- parent-prepared `/tmp/agent` with nan-only auth, the spike's NaN model declarations, low defaults and medium maximum;
- pinned pi-subagents and gentle-pi already installed under `/work/experiments/agent-runtime-spike/runtime/node_modules`;
- ephemeral `/tmp`; the parent discards the container and its credential copy afterwards.

```sh
# From this worktree. No dependency installation occurs in this runner.
bash experiments/orchestrator-e2e/run.sh E1 E2 E3 E4 E5 E6
# Credential-free local observer tests:
node --test experiments/orchestrator-e2e/runner.test.mjs
```

`run.sh` reuses the spike's Docker-group fallback and safe foreground pattern, always supplies `docker exec -u`, resynchronizes the read-only host checkout with the parent-authorized tar command and builds with `tsc --build`. `run.mjs` adapts the spike's JSON-mode spawning, EOF handling, usage accounting, case filtering and deadlines. **It does not invoke the original runner**, whose install fallback and conditional OpenAI removal are unsuitable here. No npm/pnpm install is run, in `/work` or anywhere else.

Only non-secret settings are updated: configured harness package, child observation extension, low NaN defaults and child-only observer overrides. Real calls are NaN glm5.3-flash / qwen3.6, low/medium, inside the container. Raw stdout/stderr are counted and discarded, not written into the repository; only allowlisted structured harness results and metadata are retained. Provider error bodies are never persisted. The parent must still perform the requested credential scan.

An exhausted `/tmp/gs-e2e-events.jsonl` budget is deliberately retained across invocations; the runner will NOT_RUN further cases. It is not a fresh authorization to reset that file. The corrected guard has only mocked lifecycle evidence, so any authorized rerun also needs an outside watchdog and full child/code-process accounting.

## Versions and verification

Container: Pi **1.4.0**, Node **22.23.4**, pi-subagents **0.82.1**, gentle-pi **4.3.0**. Host: Node **24.18.0**, pnpm **11.1.1**. No dependencies changed.

| Command | Result |
| --- | --- |
| `node --test packages/harness/extensions/code-checks.test.mjs` | 4/4 pass after the two observed RED failures. Initial prebuild run could not resolve ledger/dist; `pnpm typecheck` supplied the missing build. |
| `node --test packages/harness/extensions/delegation.test.mjs` | 10/10 pass after observed output-schema and wrapped-config RED failures. |
| `node --test experiments/orchestrator-e2e/runner.test.mjs` | 2/2 pass after both guards failed RED. |
| `pnpm --filter @gentle-science/core test` | 137/137 pass. |
| `pnpm --filter @gentle-science/harness test` | Final 233/233 pass. Earlier 230/231 run failed `bounds an uncooperative mocked model with a service deadline`; no deadline code was changed. Retained as an observed timing failure, not a declared baseline exemption. |
| `pnpm typecheck` | Pass. |
| `pnpm exec biome check .` | Final exit 0, baseline **4 warnings and 2 infos**. First run found import ordering in code.ts; corrected, then rechecked. |

A credential-free inline differential check imported the previous codeDelegate from HEAD in a fresh system-temp directory and compared normalized public results for existing success, research rejection and ancestor rejection with the new code. All matched; no subprocess/model executed. Scratch was removed. It is not a live subprocess stdout/stderr differential; those defaults were not exercised by that check.

The parent must remove the prepared container when evidence retention is complete. Container scratch includes `/tmp/gs-e2e-*`, `/tmp/gs-delegation-*`, `/tmp/pi-subagent-session-*`, `/tmp/pi-subagents-uid-1000`, and the parent-owned `/tmp/agent` and `/tmp/gs`. No scratch or tool cache remains in the host worktree. `docker top … -eo pid,comm` after execution showed only `tini` and `sleep`, not detached model processes.

## What remains unverified

Reliable first-attempt typed reports; a completed two-model blind panel and verdict-free judge map; live low→medium audit collection after the wrapping fix; panel CheckRecords followed by ledger_findings; accurate total accounting of all subprocesses; corrected guard behavior against real concurrent requests; interactive confirmation, supervisor/reply lifecycle, persistence/resume, and production reliability. Different model names and canary exclusion do not establish scientific independence.
