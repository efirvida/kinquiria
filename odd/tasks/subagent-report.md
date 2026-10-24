# Subagent report contract (ARCHITECTURE.md 9.4)
Objective: what a subagent returns is a bounded, checkable declaration, so the parent keeps its context and no global verdict can be said.
Branch: `feat/core-subagent-report`.

## Specs
- `validateSubagentReport`: `ok`, and id arrays `artifactIds`, `claimIds`, `derivationIds`, `checksRun`, `checksFailed` (ids, never content; at most 100 each); `blockedReason` required when `ok` is false (a failure is recorded, not omitted); optional `nextStep`; unknown keys refused; at most 8000 bytes (about the scout's 2k tokens).
- `validateScoutReport`: adds `findings` of `{ref: "path:line" or "path:start-end", note <= 300 chars}`, at most 40.
- `validateVerifierReport`: adds `judgements` per subject **revision**, `dimension` and `outcome` from the existing check vocabulary, a reason and limitations, and `separation` {exposure, contextSeparated, sameModelFamily true | false | "unknown"} (P9: separation is declared, independence is not claimed). There is no field for a global verdict, and an extra `verified` key is refused.

## Not done
Enforcement at the point a subagent's reply is received (that depends on the subagent runtime); recording a judgement as a ledger check (a write path with the verifier posture); the prompts that ask for these shapes.

## Log
- **RED**: `Module './index.js' has no exported member 'validateSubagentReport'` (and the three others).
- First GREEN: two failures. One was a real defect in the code (a blank `blockedReason` on a failed run was reported twice), fixed in the code; one was my test (`undefined` triggered the default parameter), fixed in the test.
- **GREEN**: core 133/133 (121 + 12); lint 4 warnings and 2 infos.
