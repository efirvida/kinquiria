# Orchestrator end to end with real models (2026-10-25)

Objective: observe, for the first time, the research orchestrator of `packages/harness` (ADR-0012; built in `c208556` and `9b907b2`) working in Pi with pi-subagents and real models. Each case below gets PASS, FAIL or NOT_RUN, with evidence. If a case fails because of a defect in our code, fix it test-first within the allowed surfaces, then rerun the case and record both the failure and the fix.

## Allowed edit surfaces

experiments/orchestrator-e2e/**
odd/tasks/orchestrator-e2e.md
packages/harness/**
packages/core/src/subagent.ts
packages/core/src/subagent.test.ts

## Authorization granted by the owner (same as the spike; do not widen it)

- Model calls happen **only inside the dev container** (`gentle-science-dev` image, `gs-net`).
- **The only credential** is `/home/efirvida/.gentle-shell/agent/auth.json`.
  - Mount it read-only, copy it into a private temporary `PI_CODING_AGENT_DIR` (mode 600) and discard it on exit.
  - Never print or persist any value of it. Redact credential strings from all output.
  - Do not mount `~/.claude` or any other part of `~/.gentle-shell`.
- **Models:** NaN only (provider `nan`, declared in the temporary `models.json` exactly as `experiments/agent-runtime-spike/run.mjs` does). Any NaN model is allowed; switch models if a quota runs out. Do not call `openai/*`: remove the OpenAI entry from the disposable copy, as the spike did, so no OAuth refresh can happen. No Claude. No thinking level above `medium`; set the ceiling to `medium`.
- **Budget:** stop at about 300k reported tokens in total, and report the tokens for each case.
- **Network:** model providers only. Install nothing from the network: the pinned `pi-subagents@0.82.1` and `gentle-pi@4.3.0` are already in the volume at `/work/experiments/agent-runtime-spike/runtime/node_modules/`.
- **Never run `npm install` or `pnpm install` in `/work`**: it rewrote the root manifest during the spike.

## Setup

- **Build the code under test inside the container from the host checkout**, not from the stale volume clone. Mount this worktree read-only and copy or clone it into container `/tmp`. Install offline from the volume's pnpm store (`pnpm install --offline --frozen-lockfile --store-dir /work/.pnpm-store`, run in the `/tmp` copy, never in `/work`), then build with `tsc --build`.
  - Use the image entrypoint with `DEVC_UID`/`DEVC_GID` on `gs-net`, as `docker/devcontainer.sh` does.
  - If the copy needs a host edit (a fix), rebuild the copy.
- **Load in Pi:** our package (`-e <copy>/packages/harness`) plus pi-subagents (`-e .../pi-subagents`). Its agents must come from our package's `pi.subagents.agents` key, not from a copied `agents/` directory. Run non-interactive (`--mode json`, `--no-session`) and parse events, as the spike's `run.mjs` does. Reuse its credential handling, redaction and budget guard.
- **Fixture:**
  - a throwaway research workspace in `/tmp`, with a small ledger (one source, one claim, one evidence link; build it with `@gentle-science/ledger` as `packages/harness/src/ledger-tools.test.ts` does) and a short markdown "paper" whose text supports or refutes the claim;
  - a separate tiny git code repository for `code_delegate`, outside the research workspace.

## Cases

- **E1 Loading.** In the parent session:
  - our tools are visible: `delegate`, `delegate_wait`, `delegate_reply`, `review_panel`, `code_delegate`, `ledger_record_checks`, `capability_search`, `capability_describe`;
  - pi-subagents' own `subagent`/`bg_wait` instructions are not part of what the orchestrator model is told to use;
  - the orchestrator prompt is in the system prompt;
  - pi-subagents lists our six agents from the package manifest.

  Record the observed output. It is the evidence issue #13 asks for.
- **E2 Delegation by kind.** Ask the orchestrator a one-read question about the paper. It must use `delegate` to `scout`, not read the file itself, and return the scout's validated report. Record the parent's tool calls and the tokens.
- **E3 Blind panel.** Ask for an audit of the fixture claim. `review_panel` runs two `verifier`s on two NaN models, then the `judge`. Check:
  - the reports are written to files;
  - the judge report has no verdict field;
  - the exposure is `blind`;
  - the children's context did not contain a parent-only marker (as the spike's S2 did).
- **E4 Thinking audit.** A `worker` delegated at `low` calls `raise_thinking` to `medium`. The report's `thinkingRaised` must carry the change, collected from our audit file. This tests whether the `GS_CHILD_CONFIG` first-line configuration survives pi-subagents' task wrapping. If it does not, fix the configuration channel.
- **E5 Code subject.** `code_delegate` with `GS_GENTLE_PI` (or the documented key) pointing at the pinned gentle-pi, on the fixture code repo, with a trivial task. Expect exit 0, a handoff path and the changed paths. Also confirm that it refuses the research workspace as a repo.
- **E6 Ledger.**
  - `ledger_record_checks` in non-interactive mode must refuse, because there is no UI to confirm.
  - Then record the panel's checks directly through the ledger API in the fixture script, and confirm that `ledger_findings` reports the expected status for the claim.

## Done when

Every case has an outcome with its evidence, and each fix has a test. `experiments/orchestrator-e2e/README.md` records how to rerun, the versions, the per-case tokens and what is still unverified. No credential value appears in any file or output. Core and harness tests and the typecheck pass, and `biome check .` stays at the baseline of 4 warnings and 2 infos. Return a summary of at most 1.5k tokens.

## Observed

**Partial execution; not acceptance. Model execution stopped after a budget overrun.**

| Case | Outcome | Accounted tokens across attempts | Evidence |
| --- | --- | ---: | --- |
| E1 | PASS | 9,034 | Attempt 3 provider tool list contains all eight requested tools and no native delegation declarations; system prompt includes the orchestrator prompt. Native discovery lists all six agents as package-owned from the harness manifest. |
| E2 | FAIL (eventual validated scout report) | ≥97,571 | Parent delegated to scout and never read the paper. Fenced output initially rejected; native structured output eventually produced a validated report with paper.md:2 and ten adults, but only after four rejected reports and repeated launches despite the no-retry brief. |
| E3 | FAIL | ≥221,827 | Two NaN model verifier children observed; no parent canary in child requests. Repeated strict validation failures prevented a complete panel/file handoff and judge. Parent reached its 240-second timeout. |
| E4 | FAIL; post-fix live rerun NOT_RUN | ≥26,759 | Worker report lacked thinkingRaised. Native wrapped verifier inputs independently showed firstLineConfig false and wrappedConfig true. Wrapped-channel regression now passes deterministically; live audit collection remains unverified. |
| E5 | PASS after fix | ≥19,419 | Research directory refused. Separate unborn repo initially failed HEAD diff after writing files; fixed test-first. Rerun exit 0, handoff path and changed paths sum.mjs and .gs-handoff-….md. Explicit nan/glm5.3-flash / low subprocess selection. |
| E6 refusal | PASS | 11,951 | Real non-interactive ledger_record_checks refused with “recording checks needs a person to confirm it; this session has no interactive user”. |
| E6 direct recording/findings | NOT_RUN | 0 additional | No completed panel existed; did not manufacture substitute checks. |

**Tokens:** 376,079 observed event tokens; at least **386,561** including recoverable older child usage. Earlier unretained child usage and two code subprocesses remain uncounted. The ~300k authorization was exceeded: model retries defeated prompt-only limits and a thrown before_provider_request hook error did not stop Pi. No further model calls were made after this was detected. Corrected experiment guards explicitly abort/shutdown and block repeat launches; deterministic RED/GREEN only, no live rerun.

**Fixes and evidence:** explicit configurable code-subprocess model/thinking (capped by existing helper); unborn-HEAD changed-path collection; native structured_output request instead of parsing fenced prose; unique standalone child-config line inside the native wrapper. Each has an observed failing regression and passing focused test. Structured output still uses a generic object schema and is insufficient for reliable posture conformance; strict validators were not relaxed. Adding the harness to disposable settings.packages fixed setup discovery without copying agents. This worker never handled credentials.

**Final host verification:** core 137/137, harness 233/233, observer 2/2; typecheck passes; biome exits 0 with baseline 4 warnings and 2 infos. An earlier harness run failed the unrelated service-deadline test under load; the final suite passed without changing that code. Initial Biome import-order error was corrected. Credential-free codeDelegate differential check matched existing success/research/ancestor-rejection public results against HEAD; no live subprocess differential claimed.

See [experiment README](../../experiments/orchestrator-e2e/README.md), selected attempt-1 through attempt-4 JSONL evidence and accounting.json for versions, commands, failures, fixes, lower-bound token accounting, rerun prerequisites and remaining unverified behavior. Parent retains container teardown/credential scan responsibility. No staging or commits.
