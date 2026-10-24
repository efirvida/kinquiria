# A repeatable smoke test with a real model
Objective: the first runs with a real model were done by hand with throw-away scripts in /tmp. Make them a documented, optional, repeatable script that is NEVER part of CI and never touches a credential unless the owner runs it.
Branch: `test/model-smoke-script` (checked out in this worktree).

## What the throw-away scripts did (reproduce this behaviour)
Inside the dev container (`docker/devcontainer.sh`), with the owner's Pi `auth.json` mounted READ-ONLY at `/auth/auth.json` and copied to a temporary `PI_CODING_AGENT_DIR` (`/tmp/piagent`, mode 600) so Pi never writes to the original; `pi --offline --no-session --mode json --no-extensions -e ./packages/harness --no-context-files --no-mcp --model openai/gpt-6-luna --tools <list>` with the prompt on stdin; the JSON event stream is read to print each tool call and error, the final answer, and, when asked, to validate the final JSON against a validator exported by `@gentle-science/core` (`validateScoutReport`, `validateVerifierReport`). A fixture builder creates a small ledger and library under `/tmp/ws`. For the scout, the agent body (`packages/harness/agents/scout.md` after its frontmatter) is appended with `--append-system-prompt`.

## Specs
- **S1** `docker/model-smoke.sh` with subcommands `lazy` (capability_search -> capability_describe -> ledger_drift on the fixture), `scout` (asks where `REVIEW_EXPOSURE` is defined in `packages/core/src`, validates the report and then runs `checkScoutFindings` from `@gentle-science/harness` on it), `verifier` (two claims against a one-line passage, validates the report), `refusal` (asks to retract a source with no interactive user; expects the refusal and no change), `skill` (runs `/lit-review "<question>" <dir>`; expects no `discovery_search` call). Each prints PASS or FAIL with the reason and the tool calls seen, and exits non-zero on FAIL.
- **S2** Credential handling is part of the spec: the script requires `GS_AUTH_JSON` (a path) to be set explicitly and refuses to run otherwise; it never prints the file or any value from it; it mounts it read-only; it prints a warning that an OAuth token near expiry could be refreshed (and a provider could rotate it) and checks the `expires` field, refusing to run when fewer than 10 minutes remain unless `GS_ALLOW_SHORT_TOKEN=1`. Model default `openai/gpt-6-luna`, overridable with `GS_MODEL`.
- **S3** `docker/README.md` gets a short section "Smoke test with a real model" with the commands, the cost note (a few thousand tokens per subcommand), that it is not in CI, the token-rotation warning, and what each subcommand does and does not prove.
- **S4** No credential, token or `auth.json` content is ever written to the repo, a log, or the script output. The script is POSIX bash with `set -euo pipefail`, and shellcheck-clean if `shellcheck` exists (do not install it).

## Tasks
- **T1** | S1-S4 | write the script and the README section. A test is not possible without a credential: add `docker/model-smoke.test.mjs` run with `node --test` that checks only what can be checked offline: the script exists and is executable; it refuses to run without `GS_AUTH_JSON` (run it with the variable unset and assert a non-zero exit and a message); it refuses when `GS_AUTH_JSON` points at a file whose `expires` is in the past, using a temporary file you create with a fake structure (no real credential); `bash -n` syntax check passes. Observe these tests FAIL before writing the script.
- **T2** | docs | append a Log section here with the RED line, GREEN, and the explicit statement that the subcommands themselves were NOT executed by the worker (no credential was given).

## Rules
No AI attribution anywhere; Do NOT commit and do NOT push (the parent verifies and commits), no network, do not read or open `~/.gentle-shell` or any `auth.json`. Before committing run `node_modules/.bin/biome check .` from this worktree root: exactly 4 warnings and 2 infos, no errors (a `.mjs` test file is linted; keep it clean). If `docker/*.test.mjs` is not picked up by any package script that is fine: say how to run it in the README section.

## Log

- RED — `node --test docker/model-smoke.test.mjs`: tests 4, pass 0, fail 4; the script did not exist (ENOENT and exit 127).
- GREEN — `node --test docker/model-smoke.test.mjs`: tests 4, pass 4, fail 0. Covers executable permissions, refusal without `GS_AUTH_JSON`, refusal of an expired synthetic credential with no disclosure or file change, and `bash -n`.
- `node_modules/.bin/biome check .`: Checked 147 files in 659ms. No fixes applied. Found 4 warnings. Found 2 infos. No errors.
- S1–S4: added the optional container script and README instructions, credential preflight and redacted event reporting. S1 scout is not fully satisfied: the current harness has no `checkScoutFindings` export. Scout explicitly fails before a model request; the future checker signature/result contract remains unverified. No out-of-scope package API was added.
- The subcommands themselves were NOT executed by the worker (no credential was given). No real credential file was opened, and no network command was run. Offline tests used only a temporary `synthetic.json`, removed in teardown.
- `shellcheck` is not installed, so shellcheck validation could not be run; it was not installed. Bash syntax passed in the offline tests.
- No commit or push was made, as required; the parent verifies and commits. There is no new commit hash to report.
- **Parent review**: the worker's tree predated #126, so its scout step could not find `checkScoutFindings`; the branch was rebased. Two corrections by the parent: `checkScoutFindings` is synchronous and returns `{findings, allConfirmed}` (the worker assumed `{ok}`); nothing else changed. Offline tests 4/4; lint 4 warnings and 2 infos.
- **Real check of the guards** (parent): without `GS_AUTH_JSON` the script exits 1 with a message; with the owner's file and 9 minutes of token left it exits 1 with "token expires in fewer than 10 minutes". The override was NOT used: a refresh could rotate the owner's token.
- **The five subcommands have not been run by this script.** The manual runs they reproduce are in `first-model-runs.md`. The script does not sync `/work` from the repository: the volume must hold a built tree (run `docker/devcontainer.sh init` or sync it) before the first run.
