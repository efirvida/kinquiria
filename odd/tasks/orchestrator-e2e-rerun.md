# Orchestrator end to end, rerun after the conformance fix (2026-10-25)

The first run ([`experiments/orchestrator-e2e/README.md`](../../experiments/orchestrator-e2e/README.md), [task](orchestrator-e2e.md)) failed E2, E3 and E4 because child reports did not conform, and it went over its budget. Commit `409402f` added an exact report schema per posture, one repair on the same run, a relaunch guard and a per-child token cap. This rerun observes whether those cases now pass. **Only E2, E3, E4 and E6's recording are rerun.** E1, E5 and E6's refusal already passed and are not repeated.

## Allowed edit surfaces

experiments/orchestrator-e2e/**
odd/tasks/orchestrator-e2e-rerun.md

No product code changes in this unit. If a case fails because of a defect in our code, record it precisely (with evidence and a proposed fix) and move on. Do not fix it here.

## Authorization granted by the owner

- **Budget: 150k reported tokens in total, hard.** It is enforced in three layers:
  - `GS_CHILD_TOKEN_CAP=40000` for every child;
  - your runner's own stop;
  - a **parent-owned watchdog** already running in the container. It sums `usage` from `/tmp/gs-e2e-events.jsonl` (lines with `kind:"assistant"`) every 2 s and SIGKILLs every `pi` process at 135k, then writes `/tmp/WATCHDOG_TRIPPED`. You must **append every assistant usage event, the parent's and every child's, to `/tmp/gs-e2e-events.jsonl`**, for example by loading the existing observer extension into the children too. Otherwise the watchdog cannot see them.
  - Never delete or reset that file, never stop the watchdog, and never start a case after `/tmp/WATCHDOG_TRIPPED` exists.
- **Models:** NaN only, with nothing above `medium`. No OpenAI and no Claude.
- **Attempts:** one attempt per case. A case that fails is recorded as FAIL; it is not retried. The relaunch guard must stay on (never pass the override).
- **Credentials:** none to handle. The parent prepared everything.
- **Network:** model providers only. Install nothing, and never run npm or pnpm install in `/work`.

## Prepared container `gs-e2e`

The setup is the same as in the first run.

- **Running commands:** `sg docker -c 'docker exec -u $(id -u):$(id -g) [-w DIR] gs-e2e <cmd>'`.
- **`PI_CODING_AGENT_DIR=/tmp/agent`:** the parent prepared it with a nan-only auth copy and these settings: defaultModel `nan/glm5.3-flash`, defaultThinking low, maxThinking medium, and modelScope `nan/*` only. **Never read, cat, copy or list `/tmp/agent/auth.json` or `/auth/auth.json`.**
- **Code under test:** a build of `d435e01` in `/tmp/gs` (from this worktree, mounted read-only at `/src-e2e`). To re-sync after editing the experiment, use the tar command in the first run's README, then `tsc --build`.
- **Pinned runtime:** `/work/experiments/agent-runtime-spike/runtime/node_modules/{pi-subagents,gentle-pi}`.
- **Reuse** the first run's runner (`experiments/orchestrator-e2e/run.mjs`, `observe.mjs`), adapted to this rerun. Write the new evidence under `experiments/orchestrator-e2e/rerun/`.

## Cases

- **E2:** a one-read question delegated to `scout`. PASS needs the parent to use `delegate` without reading the file itself, and a report that is valid on the first launch (at most one repair, on the same run).
- **E3:** `review_panel` with two `verifier`s on two NaN models, then the `judge`. PASS needs the reports written to files, a judge report with no verdict, exposure `blind`, and the parent marker absent from the children's context.
- **E4:** a `worker` at `low` calls `raise_thinking` to `medium`. PASS needs `thinkingRaised` in the report, collected from our audit file.
- **E6 recording:** turn E3's verifier judgements into `CheckRecord`s, record them through the ledger API in the fixture script (not through the tool, which needs a person), and confirm what `ledger_findings` / `FileLedger.findings()` reports for the claim.

## Done when

Each case has PASS, FAIL or NOT_RUN with sanitized evidence, the tokens per case, and whether the watchdog tripped. `experiments/orchestrator-e2e/rerun/README.md` and `## Observed` here are written. No credential value appears in any file. Return a summary of at most 1.5k tokens.

## Observed

Completed the bounded rerun on `d435e01` without product changes or retries. Detailed sanitized evidence and defect proposals: [`rerun/README.md`](../../experiments/orchestrator-e2e/rerun/README.md).

| Case | Result | Reported tokens | Evidence |
| --- | --- | ---: | --- |
| E2 | PASS | 22,354 | One scout launch; no service repair; valid report citing `paper.md:2`, ten adults; parent performed no reads. Incidental post-completion wait rejected with `unknown owned run id`. |
| E3 | FAIL | 55,557 | Two valid blind verifier files on NaN glm5.3-flash / qwen3.6; parent marker absent from every child request. Judge spawn rejected `inherit:medium` as an unknown model before any judge model request. No judge map. |
| E4 | FAIL | 15,409 | Worker called raise_thinking at low, but native `Task: GS_CHILD_CONFIG …` prefix prevented standalone config-line parsing: `child thinking audit is not configured`. No audit or collected thinkingRaised. |
| E6 recording | PASS | 0 additional | First/only offline recording used the actual valid E3 verifier files retained before judge failure. Shared fixture transaction API recorded CHK-1-1 and CHK-2-1; ledger_findings implementation and FileLedger.findings() agreed on two open semantic-support findings at the current C-1 revision. No interactive tool invocation. |
| **Total** | | **93,320** | Parent 22,824 + child 70,496. All 21 assistant events counted, including cache usage. Native completion metadata reconciles exactly for all four children. |

The runner's initial E6 NOT_RUN (completed-panel gate) is superseded by the model-free recording evidence in `rerun/recording.jsonl`; no case was relaunched. Execution order was E2, E4, E3, then offline E6. E1, E5 and E6 refusal were not repeated.

The existing observer was adapted before calls to append the watchdog's exact `kind:"assistant"`, `usage` shape for parents and children. Two new deterministic tests failed RED, then all four passed GREEN and final verification. Runner/request stop was 110k, inherited child cap 40k; relaunch guard remained enabled, with no override or resume. Models were NaN only, low/medium only. The watchdog remained running and observed the same 93,320 total; `/tmp/WATCHDOG_TRIPPED` was absent. Neither live stop threshold was reached. No credentials were opened, no installation or product mutation occurred, and no Pi processes remained after execution.

Defects are recorded, not fixed: judge model inheritance serialization; native task-prefix/config-parser mismatch; incidental completion/wait owned-id mismatch. (Correction: the "orchestrator prompt marker in all children" was a false positive of the observer, whose marker was an empty string; see `orchestrator-e2e-final.md`.) See the rerun README for exact evidence, proposed fixes, validation, and retained container scratch ownership.
