# Pi package wiring: what is observed without a model (#13)
Branch: `docs/pi-package-wiring-observed` from `77384f0`. Pi 1.4.0 in the dev container, no model, no credentials, nothing mounted from the host.

## Observed

- **Tools registered by `extensions/evidence.js`.** A probe extension that calls `pi.getAllTools()` and `pi.getActiveTools()` on `session_start` (RPC mode, `-e ./packages/harness -e probe.mjs`) lists `evidence_extract_claims` (1343 B declared) and `evidence_verify_locator` (1419 B), both `exposure: direct`, both active at `77384f0`. RPC `get_commands` does not list tools; the probe does.
- **Skills.** RPC `get_commands` with `-e ./packages/harness` and without `--no-skills` returns no `skill:*` entry, so `skills/README.md` is not loaded as a skill. Positive control in the same run: a `SKILL.md` in `--skill <dir>` is listed as `skill:demo` with source `skill`. The empty directory loads without error.

## Not observed

- **Agents.** `pi.subagents.agents` is not a Pi core resource (Pi 1.4.0 `--help` has no flag for it and `get_commands` has no agent source). Loading it depends on a subagents extension that is not in the container, so whether `agents/README.md` is read as an agent definition is **not observed**. `agents/` is tracked and exists (`package-layout.test.mjs`).
- Calling either evidence tool: needs a model and credentials.
