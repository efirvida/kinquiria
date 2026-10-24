# The model smoke script: reach Docker, and name the tools a run may use
Objective: two defects found the first time the script ran for real with the owner's token.
Branch: `fix/model-smoke-docker-and-tools` (checked out here, installed offline). Surfaces: `docker/`.
Evidence: (1) all five subcommands failed with "container or smoke check failed (raw diagnostics suppressed)" because the shell had no `docker` group: `docker info` gives "permission denied", and `docker/devcontainer.sh` already re-runs itself under `sg docker`; this script did not, and its `2>/dev/null` hid the reason. (2) Run under `sg docker`, `skill`, `verifier` and `scout` PASSED against the real model, but `lazy` and `refusal` FAILED: the script runs Pi with `--tools capability_search,capability_describe`, and Pi's allowlist also removes every tool not named from the registry, so `capability_describe` answered "capability tool not registered: ledger_drift". The allowlist must name the tool the run is meant to enable.

## Specs
- **S1** At the top of `docker/model-smoke.sh`, before anything else that needs Docker, do what `docker/devcontainer.sh` does (read its first lines): if `docker info` fails and `sg` exists and `DEVC_SG` is unset, re-exec under `sg docker` passing the same arguments and environment (including `GS_AUTH_JSON`, `GS_MODEL`, `GS_ALLOW_SHORT_TOKEN`). If Docker is still not reachable, print `FAIL: Docker is not reachable (is the current user in the docker group?)` and exit 1 BEFORE reading the credential file. The credential-guard messages and their order must not change for the cases already tested (no `GS_AUTH_JSON`; short token).
- **S2** The Pi `--tools` list per subcommand: `lazy` adds `ledger_drift`; `refusal` adds `ledger_retract_source`; `skill` unchanged; `scout` and `verifier` unchanged. Add a comment explaining why the allowlist has to name the lazily enabled tool.
- **S3** When the container run itself fails (non-zero exit with no `PASS`/`FAIL` line from the inner script), print the docker exit code (a number, nothing else from docker's output) so the cause is distinguishable from an assertion failure, still suppressing all raw diagnostics.
- **S4** `docker/README.md`: in the smoke-test section add two sentences: the script re-runs under `sg docker`, and the Pi `--tools` allowlist removes unnamed tools from the registry, so an agent's `tools:` list must name every lazily exposed tool it may enable (this also applies to `packages/harness/agents/*.md`). Do NOT edit those agent files.
- **S5** Offline tests in `docker/model-smoke.test.mjs`: add a test that, with `docker` shadowed by a fake `docker` script on PATH that always exits 1 and `sg` absent from PATH, and a valid-looking temporary `GS_AUTH_JSON` whose entries have `expires` far in the future, the script prints the Docker-not-reachable message, exits 1, and never opens the credential file (assert by pointing `GS_AUTH_JSON` at a path that does not exist: the Docker message must still be the one printed). Existing four tests keep passing.

## Tasks
- **T1** | S1-S5 | test-first | write the new test first and observe it FAIL.
- **T2** | S1-S5 | implement until green.
- **T3** | docs | append a Log: RED line, GREEN, and that the subcommands themselves were not run by the worker (no credential).

## Rules
Do NOT commit and do NOT push; no network; do not read any `auth.json` or `~/.gentle-shell`. `node --test docker/model-smoke.test.mjs` and `node_modules/.bin/biome check .` from the root (exactly 4 warnings and 2 infos, no errors).

## Log
- RED: `node --test docker/model-smoke.test.mjs` — 4 passed, 1 failed: unreachable Docker emitted the credential warning instead of the required Docker-not-reachable message.
- GREEN: `node --test docker/model-smoke.test.mjs` — all 5 tests passed, including valid-looking and nonexistent synthetic credential paths with Docker unreachable and no `sg` on PATH. Existing credential tests now use fake reachable Docker to stay independent of host permissions.
- S1-S5: added the Docker-group retry and reachability guard before credential reads, per-mode lazy-tool allowlists, numeric Docker failure diagnostics, documentation, and the offline regression test. The missing-credential guard remains first to preserve its existing message/order.
- The model subcommands themselves were not run by the worker (no credential); no real credential file was opened and no network operation was performed.
- **Parent review, run for real** (owner's token, read-only mount, nothing printed): from a shell WITHOUT docker access the script re-ran itself under `sg docker`; `lazy` and `refusal` PASSED against the model with the new allowlists; `verifier` and `scout` were refused by the token guard (9 minutes left), which is the guard working, and the override was not used. `skill` failed once because the model tried to enable a tool the allowlist excluded, which exposed that its check "did not call `discovery_search`" was vacuous when the tool was not even registered. The parent changed the `skill` allowlist to include `discovery_search`, `discovery_credentials` and `library_import_run` so the model can call them and the check means something.
