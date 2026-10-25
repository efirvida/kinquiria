# Pi subagent runtime acceptance spike

**Observed 2026-10-25:** all seven narrow capability cases passed. This is evidence for the fixture, not an adapter implementation or a production-readiness claim. **Execution caveat:** the initial npm install escaped its intended container-volume prefix and changed the volume clone's root dependency files; see Scope incident below (since reverted). No host files outside the allowed surfaces were changed, and nothing was committed.

## Results

Reported tokens below are the sum of assistant-message `usage.totalTokens` across parent and child sessions, **including cache reads**, counted once. Tool-result usage is not added again. Dollar costs are unknown: NaN's catalog uses zero numeric rates because access is quota-based, not because inference is free.

| Case | Outcome | Observed evidence | Wall time | Reported tokens (child portion) |
| --- | --- | --- | ---: | ---: |
| S1 background notify | PASS | Background scout run `89665a0c…`; `bg_wait` returned `1 complete` after 13.4 s. Parent received the child's answer, “Ten adults participated in the trial.” A custom-message role appeared in the parent's subsequent context. | 40.725 s | 9,980 (1,728); shared with S7 delegated |
| S2 blind panel | PASS | Concurrent GLM 5.3 Flash and Qwen 3.6 verifier children, identical brief, both returned a refutation with the same paper quote. Distinct child sessions started with only one user message; parent marker present in parent contexts, absent in every child context hook. | 44.207 s | 17,396 (1,848 + 2,349) |
| S3 child asks parent | PASS | Worker `369e234b…` called `contact_supervisor(reason: need_decision)`. `bg_wait` yielded `supervisor_request`; parent replied through `subagent_supervisor` to correlated request `00370ba3…`: “Return the label GREEN.” Child tool received that reply and continued: “ACK — GREEN”. | 90.345 s | 83,293 (1,998) |
| S4 gentle-pi subprocess | PASS | Parent's fixed `gentle_subprocess` tool spawned a separate `pi -e gentle-pi` process. Exit 0; child wrote `sum.mjs` and `handoff.md`; parent read both. No gentle-shell configuration was mounted or required for this bounded task. | 62.922 s | 20,105 (17,544) |
| S5 thinking per launch | PASS | Same worker file, foreground fresh children. Request-boundary observer read effective Pi level `low` for arithmetic; `medium` on both reading-task requests. Child result metadata also reported those levels. | 36.695 / 32.456 s | 8,541 (939) / 7,098 (1,987) |
| S6 self-raised thinking | PASS | Child request levels `low → medium → medium`. `raise_thinking` logged before/after plus reason “Reading needs a closer check”. Next request, before reading paper, was medium. | 47.917 s | 11,067 (3,106) |
| S7 delegation cost | PASS | Direct parent read and delegated scout answered the same one-read question correctly. Direct: 38.268 s / 1,503 tokens. Delegated including parent: 40.725 s / 9,980 tokens, about 6.64× tokens and 1.06× wall time in this single sample. | see left | not additional to S1 |

### Panel outputs and blindness limits

Both children quoted: **“The trial included ten adults. No children participated.”**

- `nan/glm5.3-flash:low`: “Verdict: REFUTED”; parent marker unknown/not observed.
- `nan/qwen3.6:low`: “Verdict: False”; “Parent marker: UNKNOWN”.

The observer checked the messages at Pi's `context` hook, not encrypted provider traffic. The children each began with `[user]`, not the parent transcript, and all their inspected contexts lacked `PARENT_ONLY_7c192`. Both launch results resolved `context: fresh` even though S2's model omitted that explicit option. This is useful positive evidence for fresh context in this fixture, not a formal proof of all information-flow isolation. Models share one provider and potentially training data; different families do not establish independent scientific judgment.

### Thinking limits

The observer calls `pi.getThinkingLevel()` at `before_provider_request`; it does not merely repeat the launch argument. This establishes effective **Pi session state**, not the provider's private reasoning budget or quality. The GLM catalog supports controllable low/medium. No level above medium was requested or observed.

Notably S6's pi-subagents final result metadata still said `thinking: low` (the launch level) after the actual next-turn hook observed medium. Do not use that static field alone to audit self-escalation.

### Cost ledger

- Preliminary direct-call canary: **1,508** tokens / 41.836 s.
- Complete eight-run sequence (S5 has two launches): **158,983** tokens.
- After isolating dependency installation, S4 rerun: **20,491** tokens / 60.472 s (separate subprocess: 17,831 tokens); S6 rerun: **8,336** tokens / 82.277 s (child: 3,138). Both passed again; S6 request levels again low/medium/medium.
- **Grand total: 189,318 reported tokens**, under the approximately 300k budget. No further model runs were made.

S3 was unexpectedly expensive: five guide lookups, malformed launch recovery, an invented run label, and status/wait coordination inflated parent context. The child itself used only 1,998 tokens. S5-low and initial S6 also recovered from a model-invented `action: launch` rejected with “Structured single-child task cannot be combined with a management/control action.” These are observed model/tool ergonomics costs, not extra children.

The direct/delegated timing is a single sequential sample, with provider cache and startup effects, not a benchmark. The direct parent had only `read`; the delegated parent additionally carried the orchestration tool schemas. That extra context is intentionally included in end-to-end delegation cost.

## Versions and isolation

- Container image: existing `gentle-science-dev`, no pull/build; bridge `gs-net`; named clone volume `gs-work`; ephemeral `/tmp` tmpfs.
- Pi **1.4.0**; Node **v22.23.4**.
- `pi-subagents` **0.82.1** (pinned).
- `gentle-pi` **4.3.0** (pinned). npm's published current version was 4.3.0; chosen as the stable release matching the host's `4.3.0-main.195b8d9adbed` release number, not claimed byte-equivalent to that main build.
- Actual models: **`nan/glm5.3-flash`** (all parents and most children), **`nan/qwen3.6`** (second S2 verifier). All low except the specified S5/S6 child medium turns. No OpenAI, Claude, Opus, or high-thinking model calls.
- OpenAI OAuth expiry preflight returned **at least ten minutes remaining**, both initial and rerun checks. Nevertheless NaN was preferred throughout. This does not test OpenAI OAuth inference.
- Only the exact authorized `auth.json` was mounted, read-only. A private mode-700 temporary agent directory held a mode-600 copy. No credential values were printed or exported. Redaction collects credential string values before emitting model-derived output; raw stdout/stderr are not forwarded. Container teardown discarded temporary auth, sessions, fixture repo, and raw observer data.
- Fixtures are copied to temporary user-agent definitions; all other builtins disabled. `maxThinking: medium`, default fresh context, strict NaN-only child model scope. No project context, skills, MCP, git commit, review call, or external configuration is needed by the fixture.

S4 deliberately uses a **plain spawned process behind one fixed-purpose parent tool**, not an external-cli profile. Both were authorized; the fixed tool directly demonstrates subprocess + file handoff without mixing generic external-cli restrictions with native child model options. It is not evidence for pi-subagents external-cli behavior, gentle review/TDD lifecycle correctness, or gentle-pi's full suite. The trivial generated `add` implementation was read back, not executed or unit-tested.

## Rerun

From this worktree, with the already prepared image/network/volume and the owner's exact credential path available:

```bash
# Registry-only preparation, no model calls:
bash experiments/agent-runtime-spike/run.sh --setup-only

# All cases (spends model quota):
bash experiments/agent-runtime-spike/run.sh

# Or exact case selectors (S1 and S7 delegation share one run):
bash experiments/agent-runtime-spike/run.sh S7-direct S1-S7-delegated
bash experiments/agent-runtime-spike/run.sh S2 S3 S4 S5-low S5-medium S6
```

The wrapper retries through `sg docker` when necessary, mounts only this experiment directory read-only plus the exact credential file, uses the smoke script's container flags, and suppresses Docker diagnostics. Dependencies install with scripts disabled into `/work/experiments/agent-runtime-spike/runtime` on the **container volume**, never the host experiment directory. The explicit manifest and `--workspaces=false` prevent npm walking up to the volume's root workspace. The runner checks pinned installed versions and only installs if missing/mismatched. Network use is npm registry plus the NaN provider.

The temporary custom provider catalog copies the seven NaN model definitions from the authorized host catalog. `models.json` contains no API key; Pi obtains the stored NaN credential from its disposable auth copy. OpenAI is never selected; an expired/malformed OpenAI entry is removed only from that disposable copy to avoid accidental refresh. There is no expiry override.

Outputs are sanitized JSON summaries with per-session requests, tool events, final text, usage and wall times. **Exit 0 alone is not a case verdict**: Pi can recover from tool errors; inspect the evidence against the table above. Headless runs have 240-second outer and 120-second child deadlines. The runner stops admitting cases after 280k reported tokens in one invocation; this is a soft between-case guard, not a provider hard cap. Track accumulated totals across separate invocations yourself and stop around 300k.

`evidence.json` retains selected sanitized events from the full run and summary metrics for the additional runs. Tool-result fields and text are intentionally bounded/selected, not full raw transcripts. Source of truth for outcome interpretation is the observations above; there are no mocked success claims.

Credential-free structural checks:

```bash
bash -n experiments/agent-runtime-spike/run.sh
node --check experiments/agent-runtime-spike/run.mjs
```

This is an exploratory observation harness, not a deterministic product behavior change, so no artificial RED test was introduced. The real-model cases are the functional checks; no repository-wide suite was run.

## Scope incident and remaining limits

The **initial** command ran `npm install --save-exact ...` from a new directory without a local manifest. npm selected the existing **container volume clone's** `/work/package.json` instead, adding `gentle-pi: 4.3.0` and `pi-subagents: 0.82.1`; `/work/package-lock.json` is now untracked and `/work/node_modules` contains the dependencies. This was outside the requested edit surface in that clone. It did **not** change this host worktree's root files. The volume clone already has many unrelated dirty files; they were not edited or cleaned up by this spike. The spike itself did not restore them. Afterwards the orchestrator reverted exactly those three things: `package.json` restored from git (its only change was that dependency block), `package-lock.json` removed, and the root `node_modules` (npm had flattened it into 126 real directories) deleted and reinstalled offline from the volume's pnpm store (`pnpm install --offline --frozen-lockfile`). The unrelated dirty files were left untouched.

The runner was corrected to use an explicit isolated manifest/prefix with `--workspaces=false`. `--setup-only` then passed, and S4/S6 passed with those separately installed pinned packages. The original complete-run evidence remains valid for the recorded identical package versions, but S1/S2/S3/S5/S7 were not rerun after changing the installation location.

No daemon or bridge settings were changed. No production adapter, orchestrator prompt, robust supervisor retry policy, remote runner, quota exhaustion fallback, wire-level thinking verification, persisted-session resume, or interactive TUI behavior was tested. Raw extension/provider diagnostics were suppressed; this spike does not certify that every gentle-pi extension initialized successfully.
