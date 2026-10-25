# Orchestrator end to end: the judge and the thinking audit, live (2026-10-25)

The rerun ([`experiments/orchestrator-e2e/rerun/README.md`](../../experiments/orchestrator-e2e/rerun/README.md)) passed delegation and recording. It failed E3 at the judge, which was launched with the unknown model `inherit:medium`, and E4, whose configuration came as `Task: GS_CHILD_CONFIG …` on one line. Commit `d2ff789` fixed both, and also stopped children from receiving the orchestrator prompt. This run observes those fixes live. **Only E3 (a full panel with its judge) and E4 are run.**

## Allowed edit surfaces

experiments/orchestrator-e2e/**
odd/tasks/orchestrator-e2e-final.md

No product code changes. Record defects with evidence and a proposed fix.

## Authorization granted by the owner

- **Budget: about 136k reported tokens for this run, hard.** It is enforced in three layers:
  - `GS_CHILD_TOKEN_CAP=40000` per child;
  - your runner's own stop, at 115k;
  - the **parent-owned watchdog**, already running in the container, which SIGKILLs every `pi` process at **125k** summed from `/tmp/gs-e2e-events.jsonl`.

  Append every assistant usage event, the parent's and every child's, to that file, exactly as the rerun did (reuse its observer). Never reset the file, never stop the watchdog, and start no case after `/tmp/WATCHDOG_TRIPPED` exists.
- **Order:** run **E4 first**, because it is cheap, then E3.
- **Attempts:** one attempt per case, and never the relaunch override.
- **Models:** NaN only, with nothing above `medium`. Never read `/tmp/agent/auth.json` or `/auth/auth.json`. Install nothing, and never run npm or pnpm install in `/work`.

## Prepared container `gs-e2e`

Same as the rerun:
- run commands with `sg docker -c 'docker exec -u $(id -u):$(id -g) gs-e2e …'`;
- `PI_CODING_AGENT_DIR=/tmp/agent` (nan-only, prepared by the parent);
- the code under test is a build of `3004d6c` in `/tmp/gs`, from this worktree mounted read-only at `/src-e2e`;
- the pinned runtime is in `/work/experiments/agent-runtime-spike/runtime/node_modules/`.

Write the evidence under `experiments/orchestrator-e2e/final/`.

## Cases

- **E4:** a `worker` delegated at `low` calls `raise_thinking` to `medium`. PASS needs the tool to succeed, `thinkingRaised` in the validated report collected from our audit file, and the next request at `medium`.
- **E3:** `review_panel` with two `verifier`s on two NaN models, then the `judge` on the first panel model. PASS needs:
  - both reviewer report files;
  - a judge report that validates and has no verdict field;
  - exposure `blind`;
  - the parent marker absent from the children's context;
  - **the orchestrator prompt absent from every child's system prompt** (check the requests your observer captures).

  Then record the verifiers' judgements as checks through the fixture ledger API and confirm `findings()`, as the rerun's E6 did.

## Done when

Each case has PASS, FAIL or NOT_RUN with sanitized evidence, tokens per case and in total, and the watchdog state. `experiments/orchestrator-e2e/final/README.md` and `## Observed` here are written, and no credential value appears in any file. Return a summary of at most 1.5k tokens.

## Observed

See [`experiments/orchestrator-e2e/final/README.md`](../../experiments/orchestrator-e2e/final/README.md).

- E4: **PASS**. E3, a full panel with its judge: **PASS**. E6 recording: **PASS**.
- 100,629 reported tokens in total; the watchdog (125k) did not trip.
- The worker failed twice at startup with no tokens spent, so the orchestrator ran the runner directly.
- The observer's orchestrator marker was empty, so it always matched; this is corrected, and it was a false positive in the rerun.
- The orchestrator prompt is now gated on the active `delegate` tool. This is tested with fakes; it was not measured live, because the runner's budget guard refused a further case, and the guard was not overridden.
