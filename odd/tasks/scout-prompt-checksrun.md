# Scout prompt: `checksRun` holds ids, not sentences
Found by running the scout subcommand repeatedly with the real model (gpt-6-luna, owner's token, 2026-10-24). One run returned a report with `"checksRun": ["Searched packages/core/src for REVIEW_EXPOSURE"]`; `validateScoutReport` rejected it correctly (`$.checksRun[0] must be an id string, not content`), and the script said only "report validation failed or report is blocked".

## Changes
- `agents/scout.md` now says `checksRun` and `checksFailed` list ids of ledger checks, that the scout records none, and that a sentence there invalidates the whole report (the verifier prompt already said it).
- `docker/model-smoke.sh` names what failed: the validator's paths and messages, or the `blockedReason`.

## Observed rate, 10 real runs of the scout subcommand
Before the prompt change: 1 failure in 2 diagnostic runs (the `checksRun` sentence). After it, in 10 runs: 8 PASS, 1 FAIL for a model typo that left a stray `]}` at the end of the JSON ("final answer is not JSON"), and the earlier run counted above. The validator rejected both kinds of malformed report, which is the intended behaviour: a consumer of a subagent report must be prepared to ask once for a resend. The `literature-review` skill should say so; not done here.

## Not done
No attempt to repair malformed JSON in the parent: strictness is the contract.
