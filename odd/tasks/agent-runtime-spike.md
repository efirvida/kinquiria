# ADR-0012 acceptance spike: pi-subagents on Pi 1.4.0 (2026-10-25)

Objective: observe, with real models, whether pi-subagents (pinned) on Pi 1.4.0 provides what [ADR-0012](../../docs/decisions/0012-orchestrator-postures-and-subagent-runtime.md) relies on. This is a spike: it records what was observed, it does not build the adapter or the orchestrator prompt.

## Allowed edit surfaces

- `experiments/agent-runtime-spike/**` (scripts, fixture agents, a tiny extension, README with results)
- `odd/tasks/agent-runtime-spike.md` (this file: fill in `## Observed`)

Nothing else in the repo. Do not commit.

## Authorization granted by the owner (do not widen it)

- **Where:** only inside the dev container (`gentle-science-dev` image, `gs-net` bridge), as `docker/model-smoke.sh` does. Never run model calls on the host.
- **Credentials:** only the owner's `/home/efirvida/.gentle-shell/agent/auth.json`, mounted **read-only**, copied into a private temporary `PI_CODING_AGENT_DIR` inside the container (mode 600), discarded on exit. Never print, log or persist any value; redact credential strings from any output as `model-smoke.sh` does. Do **not** mount `~/.claude`, any other part of `~/.gentle-shell`, SSH agents or anything else.
- **OpenAI is OAuth.** Before any run that uses an `openai/*` model, check its `expires` (as `model-smoke.sh` does) and require at least 10 minutes left. If less, do not override: skip that case, or use a NaN model instead and say so. A refresh inside the container could rotate the owner's token.
- **NaN is an API key** (provider id `nan`, entry in the same `auth.json`). Pi core does not know NaN. Declare it in the temporary agent dir's `models.json` as a custom provider: id `nan`, `api: "openai-completions"`, `baseUrl: "https://api.nan.builders/v1"`, models from gentle-pi's catalog (`/home/efirvida/.npm-global/lib/node_modules/gentle-pi/lib/nan-provider.ts`: `glm5.3`, `glm5.3-flash`, `deepseek-v4-flash`, `qwen3.8-flash`, `mimo-v2.6-flash`, `gemma4`, `qwen3.6`; copy their fields). Pi takes the stored `auth.json` credential for provider `nan` first (docs/models.md). Any NaN model may be used; if one reports exhausted quota, switch to another and record it.
- **Models and thinking:** prefer NaN models and `openai/gpt-6-luna` at low or medium thinking. `openai/gpt-6-sol` only at medium, only if a case needs it. **No Claude, no Opus, no level above `medium`.** Set pi-subagents `maxThinking: "medium"`.
- **Budget:** keep each case to a few thousand tokens; report reported tokens per run. Stop and report if the total passes about 300k reported tokens.
- **Network:** model providers and the npm registry (to install pinned packages) only.

## Setup

- Pi 1.4.0 is in the image. Install `pi-subagents@0.82.1` (peer `pi-ai >=1.2.0`), pinned, into a directory in the container volume, and load it through the temporary agent dir (settings `packages` with a local path, or `pi -e`). Read its docs (`docs/agents.md`, `docs/tool-reference.md`, `docs/models.md`, `docs/configuration.md`) inside the installed package before writing agents.
- Fixture agents in `experiments/agent-runtime-spike/agents/` (minimal frontmatter + short prompts): a `scout` (read-only tools), a `verifier` (read-only tools), a `worker`. Use a throwaway fixture workspace under container `/tmp` (a tiny git repo and one short text/markdown "paper").
- Runs non-interactive (`--mode json`, `--no-session` where possible), parsing events to report tool calls, child runs, notifications and reported tokens.
- The container's work tree is the `gs-work` volume clone, not this worktree: copy or mount `experiments/agent-runtime-spike/` from this worktree read-only, as needed.

## Cases (each: PASS / FAIL / NOT_RUN, with the evidence observed and its limits)

- **S1 Background notify.** Parent launches `scout` in background; the parent is notified natively on completion (or `bg_wait` returns), and receives the child's result.
- **S2 Blind panel.** Two `verifier` children with fresh context (no parent transcript) on two model families (e.g. `openai/gpt-6-luna:medium` and a NaN model), the same brief about one claim in the fixture paper, in parallel. Record whether each child's context really excluded the parent transcript (how you checked), and both outputs.
- **S3 Child asks parent.** A child uses the supervisor / intercom channel to ask the parent a question and continues with the answer.
- **S4 gentle-pi as subprocess.** From a parent run, launch a separate `pi` process with gentle-pi loaded (install `gentle-pi` pinned in the container; host has `4.3.0-main.195b8d9adbed`, use the published version closest to it and record which), working in the fixture git repo on a trivial code task, returning a file handoff. Either via a pi-subagents `external-cli` runner or a plain spawned process; record which and why. If gentle-pi cannot run without the owner's gentle-shell configuration, record exactly what was missing; do not copy more of `~/.gentle-shell`.
- **S5 Thinking per launch.** One `worker` definition launched twice: `:low` for a trivial task, `:medium` for a reading task. Show the effective level each child ran with (from events or session data), not only what was requested.
- **S6 Self-raised thinking.** A tiny extension (in this experiment dir) gives a child a tool `raise_thinking(level, reason)` calling Pi's `pi.setThinkingLevel()`: only raises, never above `medium`, records the reason. Observe whether the change takes effect on the child's next turn inside a pi-subagents child.
- **S7 Delegation cost.** The same small question (answerable from the fixture in one read) answered (a) by the parent directly and (b) delegated to `scout`. Report wall time and reported tokens for both.

## Done when

Every case has an outcome with evidence; `experiments/agent-runtime-spike/README.md` states how to rerun, what was observed and what was not; versions recorded (Pi, pi-subagents, gentle-pi, models); no credential value appears in any file or output. Return a short summary (≤ 1.5k tokens) of outcomes, costs and surprises.

## Observed

Run on 2026-10-25 inside `gentle-science-dev` / `gs-net`. Full evidence, rerun instructions and limitations: [experiment README](../../experiments/agent-runtime-spike/README.md) and [selected sanitized events](../../experiments/agent-runtime-spike/evidence.json).

Versions: Pi **1.4.0**, Node **v22.23.4**, pi-subagents **0.82.1**, gentle-pi **4.3.0** (published stable release matching the host main build's release number, not byte-equivalence). Actual models: `nan/glm5.3-flash` and `nan/qwen3.6`; low/medium only. OpenAI expiry guard returned at least ten minutes remaining, but **no OpenAI calls were made**. Only the authorized read-only auth file was mounted and copied privately; no extra owner configuration was mounted.

| Case | Outcome | Observed evidence | Reported tokens / wall time |
| --- | --- | --- | --- |
| S1 | PASS | Background scout `89665a0c…`; `bg_wait` returned complete and parent received “Ten adults participated in the trial.” Parent context also acquired a custom-message role. | 9,980 / 40.725 s (shared S7 delegated run) |
| S2 | PASS | Concurrent fresh GLM/Qwen verifier sessions, same brief. Both refuted “Only children participated”, quoting “The trial included ten adults. No children participated.” Both marker UNKNOWN. Child context hooks began with one user message, no parent transcript or parent-only canary; parent hooks retained the canary. This checks Pi context messages, not wire-level isolation. | 17,396 / 44.207 s |
| S3 | PASS | Child `contact_supervisor(need_decision)` → wait yielded supervisor_request → correlated parent reply selecting GREEN → child continued “ACK — GREEN”. | 83,293 / 90.345 s |
| S4 | PASS | Plain spawned separate `pi -e gentle-pi` behind a fixed parent tool (not external-cli). Exit 0; wrote `sum.mjs` exporting addition and `handoff.md`; parent read both. No gentle-shell configuration needed for this tiny task. Does not certify every extension or lifecycle feature. | 20,105 / 62.922 s |
| S5 | PASS | Same worker, effective Pi request-boundary levels low for arithmetic and medium on both reading-task turns, not merely requested flags. | low 8,541 / 36.695 s; medium 7,098 / 32.456 s |
| S6 | PASS | Child `raise_thinking` recorded low→medium and reason “Reading needs a closer check”; next two request hooks showed medium. Static pi-subagents result metadata still said low (launch level), so it is not sufficient for auditing self-escalation. Provider-private reasoning budget unverified. | 11,067 / 47.917 s |
| S7 | PASS | Same one-read adult-count question: direct parent 1,503 tokens / 38.268 s; delegated including parent 9,980 / 40.725 s. About 6.64× tokens, 1.06× wall time; single sample, different tool-schema overhead and cache effects included. | direct plus S1 above |

Token accounting sums assistant usage once across sessions, including cache reads; tool-result usage is not counted twice. Complete sequence **158,983**; preliminary direct canary **1,508**; isolated-prefix S4 rerun **20,491** / 60.472 s and S6 rerun **8,336** / 82.277 s, both PASS. **Grand total 189,318 reported tokens**. NaN monetary cost unknown; catalog zeros are quota placeholders, not evidence of free inference. S3's unexpectedly high parent cost came from repeated guide reads and malformed launch/wait recovery; its child used only 1,998 tokens.

**Scope incident:** initial npm install without a local manifest walked up to the **container-volume clone**, changing `/work/package.json` dependencies and leaving `/work/package-lock.json` plus installed modules. These volume-root writes were outside the intended surface; no host root files were changed. **Reverted afterwards by the orchestrator:** `package.json` restored from git (its only change was that dependency block), the stray `package-lock.json` removed, and the root `node_modules` (npm had flattened it into 126 real directories) deleted and reinstalled offline from the volume's pnpm store; the volume's unrelated uncommitted work was left untouched. Corrected runner uses a local manifest, explicit prefix and `--workspaces=false` under the experiment directory on the volume. Registry-only setup then passed, and S4/S6 passed there; other cases were not repeated after the location change.

No commits. Structural checks `bash -n experiments/agent-runtime-spike/run.sh` and `node --check experiments/agent-runtime-spike/run.mjs` passed. Test-first exception: observational spike, no deterministic product behavior change; real-model runs are the functional evidence, not a fabricated RED/GREEN cycle. No broad suite or production adapter implemented.
